# CareerLens Database Architecture & Schema Design

> **Status:** Design specification (no live database is connected yet, and no migration revisions have been generated). **Alembic** (`apps/api/alembic/versions/`) is the single source of truth for all future database migrations—including tables, constraints, indexes, PostgreSQL functions, triggers, RLS policies, and grants. SQLAlchemy 2.x manages application-side database interaction, while Supabase provides hosted PostgreSQL and Supabase Auth (no separate `supabase/migrations/` system is used).

## 1. Design Goals & Principles

CareerLens uses **Supabase (PostgreSQL 15+ & Supabase Auth)** as its system of record, accessed through the **FastAPI** backend (`apps/api/`). The schema is designed around five core principles:

1. **Normalized relational core:** Avoid duplicating student profile, academic, or catalog data across tables.
2. **UUID primary keys:** Aligns with [API_CONTRACT.md](./API_CONTRACT.md) and Supabase Auth (`auth.users.id`).
3. **Referential & ownership integrity:** Composite foreign keys prevent cross-student data references and mismatched course/specialization pairs at the database layer.
4. **Immutable recommendation & completed-session history:** Students can complete multiple discovery sessions and generate multiple recommendation runs without overwriting or tampering with past results.
5. **No artificial psychometrics:** Discovery sessions capture student reflections and answers without assigning marks, pass/fail outcomes, artificial aptitude scores, or psychological diagnoses.
6. **Defense-in-depth security:** Every table uses operation-specific PostgreSQL Row-Level Security (RLS) paired with FastAPI JWT verification. Sensitive student data is minimized to only what is needed for career guidance.

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    AUTH_USERS ||--|| STUDENT_PROFILES : "1:1 identity"
    STUDENT_PROFILES ||--o{ STUDENT_ATTRIBUTES : "has"
    STUDENT_PROFILES ||--o{ ACADEMIC_RECORDS : "has"
    ACADEMIC_RECORDS ||--o{ SUBJECT_MARKS : "contains"

    STUDENT_PROFILES ||--o{ DISCOVERY_SESSIONS : "starts"
    ACADEMIC_RECORDS |o--o{ DISCOVERY_SESSIONS : "informs (same student)"
    DISCOVERY_SESSIONS ||--o{ DISCOVERY_QUESTIONS : "asks (1..10)"

    DISCOVERY_SESSIONS ||--o{ RECOMMENDATION_RUNS : "produces (same student)"
    STUDENT_PROFILES ||--o{ RECOMMENDATION_RUNS : "owns"
    RECOMMENDATION_RUNS ||--o{ RECOMMENDATION_ITEMS : "contains"

    COURSES ||--o{ SPECIALIZATIONS : "offers"
    COURSES ||--o{ COURSE_CAREERS : "leads_to"
    SPECIALIZATIONS |o--o{ COURSE_CAREERS : "narrows (same course)"
    CAREERS ||--o{ COURSE_CAREERS : "mapped_from"

    COURSES |o--o{ RECOMMENDATION_ITEMS : "recommended"
    SPECIALIZATIONS |o--o{ RECOMMENDATION_ITEMS : "recommended (same course)"
    CAREERS |o--o{ RECOMMENDATION_ITEMS : "recommended"

    STUDENT_PROFILES ||--o{ SAVED_COURSES : "bookmarks"
    COURSES ||--o{ SAVED_COURSES : "bookmarked_by"
    SPECIALIZATIONS |o--o{ SAVED_COURSES : "optional_focus (same course)"

    STUDENT_PROFILES ||--o{ SAVED_CAREERS : "bookmarks"
    CAREERS ||--o{ SAVED_CAREERS : "bookmarked_by"
```

---

## 3. Initial MVP Tables vs. Future Extensions

### Initial MVP Tables (14 tables)

| Domain | Tables |
| --- | --- |
| **Student Profile & Self-Reflection** | `student_profiles`, `student_attributes` |
| **Academics** | `academic_records`, `subject_marks` |
| **Adaptive Discovery** | `discovery_sessions`, `discovery_questions` |
| **Recommendations** | `recommendation_runs`, `recommendation_items` |
| **Catalog (Courses & Careers)** | `courses`, `specializations`, `careers`, `course_careers` |
| **Student Bookmarks** | `saved_courses`, `saved_careers` |

### Future-Extension Tables (Deferred)

| Domain | Planned Tables | Purpose |
| --- | --- | --- |
| **AI Career Assistant Chat** | `ai_conversations`, `ai_messages` | Multi-turn follow-up Q&A linked to `student_profiles.id` and optionally `recommendation_runs.id`. Deferred so the initial schema stays focused on core discovery and recommendations. |

---

## 4. Detailed Table Specifications

All timestamps use `TIMESTAMPTZ` in UTC (matching ISO 8601 UTC in [API_CONTRACT.md](./API_CONTRACT.md)). Primary keys default to `gen_random_uuid()` unless referencing `auth.users.id`.

### 4.1 Student Profile & Self-Reflection

#### `student_profiles`
One-to-one extension of `auth.users` holding minimal student identity and self-description.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK`, `FK -> auth.users(id) ON DELETE CASCADE` | Matches Supabase Auth user ID |
| `full_name` | `TEXT` | `NOT NULL` | Display name |
| `current_education_level` | `TEXT` | `NOT NULL`, `CHECK (IN ('10th', '12th'))` | Student's current stage |
| `board_or_curriculum` | `TEXT` | `NULL` | Optional board (e.g., CBSE, ICSE, State) |
| `self_description` | `TEXT` | `NULL` | Free-text summary of goals and background |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Maintained by `set_updated_at()` trigger |

#### `student_attributes`
Normalized list of a student's strengths, weaknesses, interests, skills, challenges, and preferences.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Attribute ID |
| `student_id` | `UUID` | `NOT NULL`, `FK -> student_profiles(id) ON DELETE CASCADE` | Owner student |
| `attribute_type` | `TEXT` | `NOT NULL`, `CHECK (IN ('strength', 'weakness', 'interest', 'skill', 'challenge', 'preference'))` | Category |
| `label` | `TEXT` | `NOT NULL` | Short descriptor (e.g., "Problem Solving", "Public Speaking") |
| `notes` | `TEXT` | `NULL` | Optional student context |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Maintained by `set_updated_at()` trigger |

- **Unique Index:** `UNIQUE (student_id, attribute_type, lower(label))` prevents duplicate entries per category.

---

### 4.2 Academic Records & Subject-Wise Marks

#### `academic_records`
Stores a student's academic milestone (10th and/or 12th) without overwriting earlier levels.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Record ID |
| `student_id` | `UUID` | `NOT NULL`, `FK -> student_profiles(id) ON DELETE CASCADE` | Owner student |
| `education_level` | `TEXT` | `NOT NULL`, `CHECK (IN ('10th', '12th'))` | Academic stage |
| `stream` | `TEXT` | `NULL` | Optional stream for 12th (e.g., Science, Commerce, Arts) |
| `board_or_curriculum` | `TEXT` | `NULL` | Board/curriculum for this record |
| `academic_year` | `SMALLINT` | `NULL`, `CHECK (academic_year BETWEEN 2000 AND 2100)` | Year of completion or current year |
| `overall_percentage` | `NUMERIC(5,2)` | `NULL`, `CHECK (overall_percentage BETWEEN 0 AND 100)` | Optional aggregate percentage |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Maintained by `set_updated_at()` trigger |

- **Composite Unique Constraint:** `UNIQUE (id, student_id)` — required target for composite FK from `discovery_sessions`.

#### `subject_marks`
Subject-level marks belonging to a specific `academic_records` entry.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Subject mark ID |
| `academic_record_id` | `UUID` | `NOT NULL`, `FK -> academic_records(id) ON DELETE CASCADE` | Parent academic record |
| `subject_name` | `TEXT` | `NOT NULL` | Subject name (e.g., Mathematics, Biology, Accountancy) |
| `marks_obtained` | `NUMERIC(6,2)` | `NOT NULL`, `CHECK (marks_obtained >= 0)` | Marks scored |
| `max_marks` | `NUMERIC(6,2)` | `NOT NULL`, `CHECK (max_marks > 0 AND marks_obtained <= max_marks)` | Maximum possible marks |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Maintained by `set_updated_at()` trigger |

- **Unique Index:** `UNIQUE (academic_record_id, lower(subject_name))` ensures one entry per subject per academic record.

---

### 4.3 Adaptive Discovery Sessions & Questions

#### `discovery_sessions`
Tracks each adaptive discovery session while preserving all historical sessions.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Session ID |
| `student_id` | `UUID` | `NOT NULL`, `FK -> student_profiles(id) ON DELETE CASCADE` | Owner student |
| `academic_record_id` | `UUID` | `NULL` | Optional academic context used for this session |
| `education_level` | `TEXT` | `NOT NULL`, `CHECK (IN ('10th', '12th'))` | Education level at session time |
| `status` | `TEXT` | `NOT NULL DEFAULT 'in_progress'`, `CHECK (IN ('in_progress', 'completed', 'abandoned'))` | Session lifecycle state |
| `max_questions` | `SMALLINT` | `NOT NULL DEFAULT 10`, `CHECK (max_questions BETWEEN 5 AND 10)` | Target upper bound (5–10, max 10) |
| `started_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Session start time |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | Completion timestamp |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Maintained by `set_updated_at()` trigger |

- **Composite Unique Constraint:** `UNIQUE (id, student_id)` — required target for composite FK from `recommendation_runs`.
- **Ownership-Safe Composite FK:** `FOREIGN KEY (academic_record_id, student_id) REFERENCES academic_records(id, student_id) ON DELETE SET NULL (academic_record_id)` (PostgreSQL 15+ column-specific `SET NULL`). When `academic_record_id` is non-null, PostgreSQL guarantees the referenced academic record belongs to the exact same `student_id`.
- **Status/Timestamp Check Constraint:** `CHECK ((status = 'completed' AND completed_at IS NOT NULL) OR (status <> 'completed' AND completed_at IS NULL))`.

#### `discovery_questions`
Stores ordered adaptive questions (1 to 10) and the student's editable answers.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Question ID |
| `session_id` | `UUID` | `NOT NULL`, `FK -> discovery_sessions(id) ON DELETE CASCADE` | Parent session |
| `question_order` | `SMALLINT` | `NOT NULL`, `CHECK (question_order BETWEEN 1 AND 10)` | 1-based sequence within the session |
| `prompt_text` | `TEXT` | `NOT NULL` | Adaptive question shown to the student |
| `question_type` | `TEXT` | `NOT NULL`, `CHECK (IN ('single_choice', 'multi_choice', 'open_text'))` | Input format |
| `options` | `JSONB` | `NULL` | Choice options for choice-based questions (justified flexible structure) |
| `answer_text` | `TEXT` | `NULL` | Student's free-text or selected answer |
| `selected_options` | `JSONB` | `NULL` | Structured selections for choice-based questions |
| `answered_at` | `TIMESTAMPTZ` | `NULL` | Timestamp when answered or last revised |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Maintained by `set_updated_at()` trigger |

- **Unique Constraint:** `UNIQUE (session_id, question_order)` guarantees strict ordering and prevents duplicate question slots.
- **No Grading:** Deliberately excludes marks, pass/fail columns, or diagnostic labels.

#### Discovery Session Lifecycle & Question Protection

Because PostgreSQL RLS restricts **rows** rather than individual **columns**, protecting generated questions and session lifecycle fields combines **DB constraints**, **column-level `GRANT`/`REVOKE`**, **RLS policies**, and **triggers**:

| Rule | Enforcement Mechanism |
| --- | --- |
| Maximum 10 questions & no duplicate ordering | **DB Constraints:** `CHECK (question_order BETWEEN 1 AND 10)` and `UNIQUE (session_id, question_order)` |
| Questions can ONLY be inserted while parent session is `in_progress` and `question_order <= max_questions` | **FastAPI Path B Pre-Check + Trigger (`BEFORE INSERT` on `discovery_questions`):** Both reject any insert—including via Path B (`service_role`)—if parent `discovery_sessions.status <> 'in_progress'` or `question_order > parent.max_questions` |
| `completed_at` present iff `status = 'completed'` | **DB Constraint:** `CHECK ((status = 'completed' AND completed_at IS NOT NULL) OR (status <> 'completed' AND completed_at IS NULL))` |
| Students can edit ONLY their answers (`answer_text`, `selected_options`, `answered_at`) while `in_progress` | **Column Privileges:** `REVOKE UPDATE ON discovery_questions FROM authenticated; GRANT UPDATE (answer_text, selected_options, answered_at) ON discovery_questions TO authenticated;` **+ RLS (`UPDATE`):** requires parent `student_id = auth.uid() AND status = 'in_progress'` **+ Trigger (`BEFORE UPDATE`):** blocks changes to `prompt_text`, `question_type`, `options`, `question_order`, `session_id` and blocks edits when `status <> 'in_progress'` |
| Only trusted backend can create adaptive questions | **Privileges:** `REVOKE INSERT ON discovery_questions FROM anon, authenticated;` — FastAPI creates questions via Path B after verifying the student's JWT |
| Session immutability & lifecycle transitions | **Privileges:** `REVOKE INSERT, UPDATE, DELETE ON discovery_sessions FROM anon, authenticated;` (students have `SELECT` only). **Trigger (`BEFORE UPDATE` on `discovery_sessions`, declared `VOLATILE`):** locks `student_id`, `education_level`, `max_questions`, and `started_at`. Locks `academic_record_id` against manual changes—**except** when PostgreSQL executes `ON DELETE SET NULL (academic_record_id)`. The trigger function **must be `VOLATILE`** (never `STABLE` or `IMMUTABLE`) because PostgreSQL's MVCC visibility rules allow `VOLATILE` functions to take a fresh snapshot and observe rows already deleted by the calling `DELETE` command during the FK referential action, whereas `STABLE`/`IMMUTABLE` functions reuse the caller's snapshot and would still see the deleted parent row. `VOLATILE` alone does not guarantee security: during this FK cascade exception, the trigger must explicitly verify `OLD.academic_record_id IS NOT NULL`, `NEW.academic_record_id IS NULL`, `NOT EXISTS (SELECT 1 FROM public.academic_records WHERE id = OLD.academic_record_id)`, **and** that **every** other protected/lifecycle field—`student_id`, `education_level`, `max_questions`, `started_at`, `status`, and `completed_at`—remains unchanged across **all** lifecycle states (`in_progress`, `completed`, and `abandoned`), leaving existing `discovery_questions` and session history intact. Only `academic_record_id` may be cleared (apart from normal `updated_at` maintenance where applicable); the FK cascade exception must **never** be combined with a status transition or any other protected-field change. Outside of this FK cascade, the **only mutable fields** (while `in_progress`) are `status` (`in_progress -> completed` or `in_progress -> abandoned`), `completed_at` (auto-set to `now()` on `completed`), and `updated_at` (via `set_updated_at()`); once `completed` or `abandoned`, all further updates are rejected except the legitimate `ON DELETE SET NULL` cascade on `academic_record_id`. *(Note: exact snapshot visibility and trigger firing order under single-row and multi-row `DELETE` cascades must be confirmed against PostgreSQL 15+ during migration testing rather than assumed.)* |

**Required Migration Tests for `discovery_sessions` Trigger & Cascade:**
- Execute tests with a sufficiently privileged database test role that has `UPDATE` permission on `academic_record_id` (so a column-permission error is never mistaken for a passing trigger test).
- Manual `UPDATE` setting `academic_record_id = NULL` while the referenced `academic_records` row still exists must fail.
- Manual `UPDATE` replacing `academic_record_id` with another `academic_records.id` must fail.
- Deleting the referenced `academic_records` row must succeed and set `discovery_sessions.academic_record_id` to `NULL`, leaving all other protected fields (`student_id`, `education_level`, `max_questions`, `started_at`) and existing `discovery_questions` / session history intact:
  - An `in_progress` session must remain `in_progress` with `completed_at IS NULL`.
  - A `completed` session must remain `completed` with its original `completed_at`.
  - An `abandoned` session must remain `abandoned` with `completed_at IS NULL`.
- Include a multi-row `DELETE` case (deleting multiple `academic_records` rows linked to multiple `discovery_sessions` in one statement) to confirm visibility and ordering behavior.

---

### 4.4 Course, Specialization & Career Catalog

#### `courses`
Canonical catalog of 10th-standard educational pathways (streams/diplomas) and 12th-standard undergraduate courses.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Course/pathway ID |
| `slug` | `TEXT` | `NOT NULL UNIQUE` | Stable URL/API identifier |
| `title` | `TEXT` | `NOT NULL` | Display title (e.g., "Science (PCM)", "B.Tech Computer Science") |
| `target_education_level` | `TEXT` | `NOT NULL`, `CHECK (IN ('10th', '12th'))` | Stage this pathway/course targets |
| `category` | `TEXT` | `NOT NULL`, `CHECK (IN ('stream', 'diploma', 'undergraduate', 'vocational'))` | Pathway classification |
| `summary` | `TEXT` | `NOT NULL` | Overview of the pathway or course |
| `eligibility_notes` | `TEXT` | `NULL` | Subject or stream prerequisites |
| `typical_duration` | `TEXT` | `NULL` | e.g., "2 years", "4 years" |
| `is_active` | `BOOLEAN` | `NOT NULL DEFAULT true` | Soft-visibility flag for catalog maintenance |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Maintained by `set_updated_at()` trigger |

#### `specializations`
Focused tracks within a course or pathway (e.g., "Artificial Intelligence" under B.Tech, or "Biotechnology" under B.Sc).

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Specialization ID |
| `course_id` | `UUID` | `NOT NULL`, `FK -> courses(id) ON DELETE CASCADE` | Parent course |
| `slug` | `TEXT` | `NOT NULL` | Unique within course |
| `title` | `TEXT` | `NOT NULL` | Specialization name |
| `summary` | `TEXT` | `NOT NULL` | Description |
| `is_active` | `BOOLEAN` | `NOT NULL DEFAULT true` | Soft-visibility flag |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Maintained by `set_updated_at()` trigger |

- **Unique Constraints:** `UNIQUE (course_id, slug)` and `UNIQUE (id, course_id)` (required target for composite FKs from `course_careers`, `recommendation_items`, and `saved_courses`).

#### `careers`
Canonical catalog of career paths and opportunities.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Career ID |
| `slug` | `TEXT` | `NOT NULL UNIQUE` | Stable identifier |
| `title` | `TEXT` | `NOT NULL` | Career title (e.g., "Software Engineer", "Clinical Psychologist") |
| `domain` | `TEXT` | `NOT NULL` | Broad industry/domain |
| `summary` | `TEXT` | `NOT NULL` | Role overview and day-to-day focus |
| `typical_roles` | `JSONB` | `NULL` | Flexible list of related job titles |
| `growth_outlook` | `TEXT` | `NULL` | Qualitative career outlook |
| `is_active` | `BOOLEAN` | `NOT NULL DEFAULT true` | Soft-visibility flag |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Maintained by `set_updated_at()` trigger |

#### `course_careers`
Many-to-many mapping linking courses (and optional specializations) to resulting career opportunities.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Mapping ID |
| `course_id` | `UUID` | `NOT NULL`, `FK -> courses(id) ON DELETE CASCADE` | Course/pathway |
| `specialization_id` | `UUID` | `NULL` | Optional specialization |
| `career_id` | `UUID` | `NOT NULL`, `FK -> careers(id) ON DELETE CASCADE` | Career opportunity |
| `relevance_note` | `TEXT` | `NULL` | Brief explanation of how the course connects to the career |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |

- **Course/Specialization Consistency Composite FK:** `FOREIGN KEY (specialization_id, course_id) REFERENCES specializations(id, course_id) ON DELETE CASCADE` — guarantees a specialization cannot be mapped under a different course.
- **Unique Index:** `UNIQUE (course_id, COALESCE(specialization_id, '00000000-0000-0000-0000-000000000000'::uuid), career_id)`.

---

### 4.5 Personalized Recommendations (Immutable History)

#### `recommendation_runs`
Captures each recommendation generation event tied to a discovery session. Immutable once created.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Run ID |
| `session_id` | `UUID` | `NOT NULL` | Source discovery session |
| `student_id` | `UUID` | `NOT NULL`, `FK -> student_profiles(id) ON DELETE CASCADE` | Owner student |
| `education_level` | `TEXT` | `NOT NULL`, `CHECK (IN ('10th', '12th'))` | Stage for which recommendations were generated |
| `summary` | `TEXT` | `NOT NULL` | High-level personalized guidance summary |
| `ai_provider` | `TEXT` | `NULL` | Provider identifier (provider-independent observability) |
| `model_name` | `TEXT` | `NULL` | Model identifier used for generation |
| `prompt_version` | `TEXT` | `NULL` | Internal prompt template version |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Generation timestamp (no `updated_at` — immutable) |

- **Ownership-Safe Composite FK:** `FOREIGN KEY (session_id, student_id) REFERENCES discovery_sessions(id, student_id) ON DELETE CASCADE` — guarantees `recommendation_runs.student_id` owns the referenced `discovery_sessions` row.

#### `recommendation_items`
Individual primary and alternative recommendations within a `recommendation_runs` record. Immutable once created.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Item ID |
| `run_id` | `UUID` | `NOT NULL`, `FK -> recommendation_runs(id) ON DELETE CASCADE` | Parent recommendation run |
| `recommendation_tier` | `TEXT` | `NOT NULL`, `CHECK (IN ('primary', 'alternative'))` | Main vs. alternative pathway |
| `rank_order` | `SMALLINT` | `NOT NULL`, `CHECK (rank_order >= 1)` | Display order within tier |
| `course_id` | `UUID` | `NULL`, `FK -> courses(id) ON DELETE RESTRICT` | Recommended pathway/course |
| `specialization_id` | `UUID` | `NULL` | Optional specialization |
| `career_id` | `UUID` | `NULL`, `FK -> careers(id) ON DELETE RESTRICT` | Optional associated career |
| `title_snapshot` | `TEXT` | `NOT NULL` | Human-readable title captured at recommendation time |
| `summary_snapshot` | `TEXT` | `NULL` | Optional catalog summary captured at recommendation time |
| `explanation` | `TEXT` | `NOT NULL` | Clear explanation grounded in student profile and answers |
| `aligned_factors` | `JSONB` | `NULL` | Structured list of cited strengths, interests, and subjects (no artificial scores) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp (no `updated_at` — immutable) |

- **Course/Specialization Consistency:**
  - `CHECK (specialization_id IS NULL OR course_id IS NOT NULL)` — prevents an orphaned specialization without its parent course.
  - `FOREIGN KEY (specialization_id, course_id) REFERENCES specializations(id, course_id) ON DELETE RESTRICT` — guarantees `specialization_id` belongs to `course_id`.
- **Target Presence Check:** `CHECK (course_id IS NOT NULL OR specialization_id IS NOT NULL OR career_id IS NOT NULL)`.
- **Unique Constraint:** `UNIQUE (run_id, recommendation_tier, rank_order)`.
- **Catalog History Preservation:** `title_snapshot` and `summary_snapshot` preserve what was shown to the student even if catalog wording changes later, while `ON DELETE RESTRICT` prevents deleting referenced catalog items (use `is_active = false` to retire them).

---

### 4.6 Saved Courses & Careers

#### `saved_courses`
| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Bookmark ID |
| `student_id` | `UUID` | `NOT NULL`, `FK -> student_profiles(id) ON DELETE CASCADE` | Owner student |
| `course_id` | `UUID` | `NOT NULL`, `FK -> courses(id) ON DELETE CASCADE` | Bookmarked course/pathway |
| `specialization_id` | `UUID` | `NULL` | Optional saved specialization |
| `notes` | `TEXT` | `NULL` | Optional personal note |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Bookmark timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Maintained by `set_updated_at()` trigger (for note edits) |

- **Course/Specialization Consistency Composite FK:** `FOREIGN KEY (specialization_id, course_id) REFERENCES specializations(id, course_id) ON DELETE SET NULL (specialization_id)` (PostgreSQL 15+ column-specific `SET NULL`) — guarantees a saved specialization belongs to the saved course.
- **Unique Constraint:** `UNIQUE (student_id, course_id)`.

#### `saved_careers`
| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Bookmark ID |
| `student_id` | `UUID` | `NOT NULL`, `FK -> student_profiles(id) ON DELETE CASCADE` | Owner student |
| `career_id` | `UUID` | `NOT NULL`, `FK -> careers(id) ON DELETE CASCADE` | Bookmarked career |
| `notes` | `TEXT` | `NULL` | Optional personal note |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Bookmark timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Maintained by `set_updated_at()` trigger (for note edits) |

- **Unique Constraint:** `UNIQUE (student_id, career_id)`.

---

## 5. Ownership Consistency & Data Integrity Summary

### 5.1 Composite Foreign Key Matrix

| Child Table | Composite FK | Parent Target | Guarantee |
| --- | --- | --- | --- |
| `discovery_sessions` | `(academic_record_id, student_id)` | `academic_records(id, student_id)` | A session cannot reference another student's academic record |
| `recommendation_runs` | `(session_id, student_id)` | `discovery_sessions(id, student_id)` | A recommendation run's student must own its discovery session |
| `recommendation_items` | `(specialization_id, course_id)` | `specializations(id, course_id)` | A recommendation item cannot pair a specialization with the wrong course |
| `saved_courses` | `(specialization_id, course_id)` | `specializations(id, course_id)` | A saved specialization must belong to the saved course |
| `course_careers` | `(specialization_id, course_id)` | `specializations(id, course_id)` | A course-career mapping cannot pair a specialization with the wrong course |

### 5.2 Timestamp Maintenance & Account Deletion
- **Automatic `updated_at`:** A shared `BEFORE UPDATE` trigger function (`set_updated_at()`) updates `NEW.updated_at = now()` on all mutable tables (`student_profiles`, `student_attributes`, `academic_records`, `subject_marks`, `discovery_sessions`, `discovery_questions`, `courses`, `specializations`, `careers`, `saved_courses`, `saved_careers`). Immutable tables (`recommendation_runs`, `recommendation_items`, `course_careers`) omit `updated_at`.
- **Account Deletion Cascade:** Deleting a user in `auth.users` cascades to `student_profiles`, which cascades cleanly to `student_attributes`, `academic_records` (→ `subject_marks`), `discovery_sessions` (→ `discovery_questions`), `recommendation_runs` (→ `recommendation_items`), `saved_courses`, and `saved_careers`. Catalog rows remain untouched.

### 5.3 Indexing Strategy

| Table | Index | Purpose |
| --- | --- | --- |
| `student_attributes` | `(student_id, attribute_type)` | Fetch strengths/weaknesses/interests/skills/challenges/preferences |
| `academic_records` | `(student_id, education_level)` | Retrieve a student's 10th/12th academic history |
| `subject_marks` | `(academic_record_id)` | Join subject marks and support RLS parent lookup |
| `discovery_sessions` | `(student_id, created_at DESC)` | List discovery history newest-first |
| `discovery_questions` | `(session_id, question_order)` | Ordered Q&A retrieval and RLS parent lookup |
| `recommendation_runs` | `(student_id, created_at DESC)` and `(session_id)` | List recommendation history and lookup by session |
| `recommendation_items` | `(run_id, recommendation_tier, rank_order)` | Fetch primary/alternative items in order and support RLS |
| `courses` | `(target_education_level, is_active)` | Filter active pathways/courses for 10th vs. 12th |
| `specializations` | `(course_id, is_active)` | List active specializations for a course |
| `course_careers` | `(course_id)` and `(career_id)` | Bidirectional course-to-career exploration |
| `saved_courses` | `(student_id, created_at DESC)` | List student's saved courses |
| `saved_careers` | `(student_id, created_at DESC)` | List student's saved careers |

---

## 6. Supabase Row-Level Security (RLS) & Privilege Architecture

RLS is **enabled on every table** in the `public` schema (default deny-all). Because RLS policies evaluate **row-level visibility** and do **not** revoke underlying SQL grants—and because PostgreSQL grants `EXECUTE` on new functions to `PUBLIC` by default—migrations must explicitly strip both existing-object and future-object default privileges before granting least-privilege permissions:

1. **Existing objects in `public`:**
   - `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;`
   - `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;`
   - `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;` (revokes privileges on functions that already exist in `public`).
2. **Future objects (global vs. schema-scoped defaults for `postgres`):**
   - **Global `PUBLIC EXECUTE` default (unscoped):** `ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;` — must **not** include `IN SCHEMA public`, because PostgreSQL's built-in `EXECUTE` grant to `PUBLIC` on newly created functions is a global default rather than a schema-scoped default.
   - **Schema-scoped defaults in `public`:**
     - `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role;`
     - `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;`
     - `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;`
   - **Role-scoping & extension note:** These `ALTER DEFAULT PRIVILEGES FOR ROLE postgres` statements apply **only** to objects created by `postgres` (the migration role), not to objects created by Supabase's internal `supabase_admin` role; they do not override internal role defaults. Extension-owned objects should be installed outside `public` (e.g., in `extensions`) where practical.
3. **Explicit least-privilege grants:** After revocation, grant only the exact table, column, and function permissions required by each application role. Any application-facing helper or RPC function that legitimately requires execution must receive an explicit, narrowly scoped `GRANT EXECUTE ON FUNCTION <schema>.<fn>(<args>) TO <role>;`—never broad function execution grants.

### 6.1 Explicit PostgreSQL Role Privileges (`GRANT` / `REVOKE`)

| Table | `anon` | `authenticated` (Path A) | `service_role` (Path B — Least Privilege) |
| --- | --- | --- | --- |
| `student_profiles` | None | `SELECT`, `INSERT`, `UPDATE (full_name, current_education_level, board_or_curriculum, self_description)` | `SELECT` only (context read for Path B) |
| `student_attributes` | None | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | `SELECT` only (context read for Path B) |
| `academic_records` | None | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | `SELECT` only (context read for Path B) |
| `subject_marks` | None | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | `SELECT` only (context read for Path B) |
| `discovery_sessions` | None | `SELECT` only | `SELECT`, `INSERT`, `UPDATE (status, completed_at)` (no `DELETE`; lifecycle trigger enforced) |
| `discovery_questions` | None | `SELECT`, `UPDATE (answer_text, selected_options, answered_at)` only | `SELECT`, `INSERT` (no `UPDATE`, no `DELETE`; `BEFORE INSERT` trigger enforced) |
| `recommendation_runs` | None | `SELECT` only | `SELECT`, `INSERT` only (`UPDATE` and `DELETE` explicitly revoked) |
| `recommendation_items` | None | `SELECT` only | `SELECT`, `INSERT` only (`UPDATE` and `DELETE` explicitly revoked) |
| `saved_courses` | None | `SELECT`, `INSERT`, `UPDATE (specialization_id, notes)`, `DELETE` | None (student-only via Path A) |
| `saved_careers` | None | `SELECT`, `INSERT`, `UPDATE (notes)`, `DELETE` | None (student-only via Path A) |
| `courses`, `specializations`, `careers`, `course_careers` | None | `SELECT` only | `SELECT`, `INSERT`, `UPDATE`, `DELETE` (admin catalog maintenance; `ON DELETE RESTRICT` protects referenced history) |

**Recommendation Immutability & `DELETE` Protection:**
- **`UPDATE`:** Explicitly revoked (`REVOKE UPDATE ON recommendation_runs, recommendation_items FROM PUBLIC, anon, authenticated, service_role;`) and backed by an unconditional `BEFORE UPDATE` trigger raising an exception.
- **`DELETE`:** Explicitly revoked (`REVOKE DELETE ON recommendation_runs, recommendation_items FROM PUBLIC, anon, authenticated, service_role;`)—we do **not** rely solely on application code or RLS, since `service_role` bypasses RLS.
- **Account-Deletion Cascade:** Deleting a user in `auth.users` (executed by Supabase Auth's internal privileged owner role) cascades through `student_profiles` to `recommendation_runs` and `recommendation_items` via `ON DELETE CASCADE`. This cascade behavior **must be verified during migration testing** to confirm `auth.users` deletion succeeds while direct `service_role` deletes remain blocked.

### 6.2 Operation-Specific RLS Policy Matrix (`authenticated` Role)

| Table | `SELECT` (`USING`) | `INSERT` (`WITH CHECK`) | `UPDATE` (`USING` / `WITH CHECK`) | `DELETE` (`USING`) |
| --- | --- | --- | --- | --- |
| `student_profiles` | `id = auth.uid()` | `id = auth.uid()` | `id = auth.uid()` / `id = auth.uid()` | No policy (denied) |
| `student_attributes` | `student_id = auth.uid()` | `student_id = auth.uid()` | `student_id = auth.uid()` / `student_id = auth.uid()` | `student_id = auth.uid()` |
| `academic_records` | `student_id = auth.uid()` | `student_id = auth.uid()` | `student_id = auth.uid()` / `student_id = auth.uid()` | `student_id = auth.uid()` |
| `subject_marks` | Parent `academic_records.student_id = auth.uid()` | Parent `academic_records.student_id = auth.uid()` | Parent `academic_records.student_id = auth.uid()` (both) | Parent `academic_records.student_id = auth.uid()` |
| `discovery_sessions` | `student_id = auth.uid()` | No policy (Path B only) | No policy (Path B only) | No policy (denied) |
| `discovery_questions` | Parent `discovery_sessions.student_id = auth.uid()` | No policy (Path B only) | Parent `student_id = auth.uid() AND status = 'in_progress'` (both) | No policy (denied) |
| `recommendation_runs` | `student_id = auth.uid()` | No policy (Path B only) | No policy (immutable) | No policy (denied) |
| `recommendation_items` | Parent `recommendation_runs.student_id = auth.uid()` | No policy (Path B only) | No policy (immutable) | No policy (denied) |
| `saved_courses` | `student_id = auth.uid()` | `student_id = auth.uid()` | `student_id = auth.uid()` / `student_id = auth.uid()` | `student_id = auth.uid()` |
| `saved_careers` | `student_id = auth.uid()` | `student_id = auth.uid()` | `student_id = auth.uid()` / `student_id = auth.uid()` | `student_id = auth.uid()` |
| `courses`, `specializations`, `careers` | `is_active = true` | No policy (admin only) | No policy (admin only) | No policy (admin only) |
| `course_careers` | Active parent `course` and `career` | No policy (admin only) | No policy (admin only) | No policy (admin only) |

### 6.3 Two Distinct Database Access Paths & Supabase Key Convention

CareerLens initializes **two completely separate Supabase clients** in FastAPI (`apps/api/`) and never mixes their credentials or headers:

#### Path A: User-Scoped Client (Student JWT + RLS)
- **Initialization:** Uses `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`) with the student's verified access token attached (`Authorization: Bearer <supabase_access_token>`).
- **Used for:** Normal student CRUD (`student_profiles`, `student_attributes`, `academic_records`, `subject_marks`, `saved_courses`, `saved_careers`), reading `discovery_sessions`, `discovery_questions`, `recommendation_runs`, `recommendation_items`, active catalog tables, and updating student answer columns on `in_progress` `discovery_questions`.
- **Enforcement:** FastAPI verifies the JWT first; PostgreSQL RLS and least-privilege table/column `GRANT`s enforce row and column isolation.

#### Path B: Separately Initialized Server-Only Privileged Client (No RLS)
- **Initialization:** Uses `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (`sb_secret_...`, Supabase's preferred modern replacement for the legacy `service_role` JWT, natively supported by `supabase-py`).
- **Strict isolation:** **Never attach or forward a student's JWT** to the privileged client. **Never** expose `SUPABASE_SECRET_KEY` to `apps/web/`, client bundles, logs, or API responses.
- **Used strictly for:**
  1. Creating `discovery_sessions`.
  2. Inserting adaptive `discovery_questions`.
  3. Transitioning `discovery_sessions.status` (`in_progress -> completed` or `abandoned`).
  4. Generating and persisting `recommendation_runs` and `recommendation_items`.
  5. Administrative catalog mutations (`courses`, `specializations`, `careers`, `course_careers`).
- **Critical Security Guarantees:**
  - **Path B bypasses RLS for BOTH `SELECT` and write operations:** `sb_secret_...` maps to PostgreSQL `service_role` (`BYPASSRLS`), so Path B **never** relies on RLS for read isolation or write protection.
  - **Student-triggered Path B operations (read & write isolation):** Before every student-triggered Path B operation (workflows 1–4), FastAPI must:
    - Verify the student's Supabase JWT and derive the authoritative `student_id` exclusively from the verified JWT `sub` claim.
    - Constrain **every** student-owned `SELECT`, `INSERT`, and `UPDATE` with that verified `student_id`.
    - Never trust a student ID supplied in a request body, query parameter, or URL path as proof of ownership; whenever a request references a resource ID (session, academic record, question, or recommendation run), explicitly verify it belongs to the authenticated student before reading or modifying it.
    - For multi-table queries, enforce ownership across the parent-child relationship chain alongside composite foreign keys.
    - Verify lifecycle and domain invariants (`status = 'in_progress'` for question inserts, `status = 'completed'` for recommendations, `education_level` consistency, and valid catalog/specialization links).
  - **Authorized administrative catalog operations (workflow 5) & Admin Revocation Policy:**
    - Separate from student-triggered workflows, catalog mutations (`courses`, `specializations`, `careers`, `course_careers`) are never exposed on student endpoints. They are executed either via reviewed SQL migrations or through dedicated admin-only FastAPI routes (`/api/v1/admin/...`).
    - **JWT validation:** FastAPI must validate the JWT signature, issuer, audience, expiration, and required claims before evaluating any administrator claim. The admin claim must come from server-controlled `app_metadata.role == "admin"`—never from user-editable `user_metadata` or request-body fields.
    - **Stale JWT limitation:** Removing `app_metadata.role` does not automatically invalidate already-issued access JWTs, and revoking refresh tokens only prevents future refreshes while existing access tokens remain valid until expiration.
    - **Chosen Revocation Policy — Immediate Live Authorization Re-Check (Option B):** Every `/api/v1/admin/...` request must pass **both** JWT validation (`app_metadata.role == "admin"`) **and** a **live, current** server-side authorization check against a trusted server-controlled administrator authorization source (such as a live server-side administrator lookup via Supabase Admin API, a live server-controlled authorization store, or another verified server-side mechanism chosen during backend implementation—without adding a new table to the approved 14-table MVP schema).
      - **No static startup env vars:** A static `ADMIN_USER_IDS` environment variable loaded only at application startup does **not** provide immediate revocation because changes may require a restart or redeploy.
      - **Source requirements:** The live authorization source must never rely on user-editable `user_metadata` or request-body role fields, must never expose administrative authority to frontend code, must avoid stale cached authorization data, and must **fail closed** (if the authorization source is unavailable or the check fails, deny administrator access rather than granting it).
      - If the current authorization source does not authorize the user, FastAPI rejects the request immediately with `403 Forbidden`, ensuring an old, unexpired JWT cannot override a removed administrator permission.
    - **Required Authorization Tests:**
      1. Administrator with a valid JWT, trusted `app_metadata.role == "admin"`, and current authorization from the live server-side source is authorized.
      2. Normal student with a valid JWT is denied with HTTP `403 Forbidden`.
      3. Client-supplied `user_metadata.role` or request-body `role` cannot grant admin access (`403 Forbidden`).
      4. Expired or invalid JWT is rejected (`401 Unauthorized`).
      5. Removing a user from the trusted live authorization source immediately blocks their next admin request (`403 Forbidden`).
      6. An unexpired old administrator JWT cannot bypass the live authorization check (`403 Forbidden`).
      7. If the live authorization source is unavailable, privileged access is denied (fail closed).
  - **Database-level backstops remain active:** Even under `service_role`, PostgreSQL **constraints, composite foreign keys, and `BEFORE INSERT`/`BEFORE UPDATE` triggers** still execute—enforcing `(session_id, student_id)` ownership, `(specialization_id, course_id)` consistency, `question_order <= max_questions`, terminal session immutability, and recommendation immutability (`recommendation_runs` / `recommendation_items` cannot be updated once inserted).

#### Environment Variable Convention
- **Frontend (`apps/web/`):** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (public only; no secret key).
- **Backend (`apps/api/`):** `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (Path A), `SUPABASE_SECRET_KEY` (Path B, server-only; never committed to Git).

#### SQLAlchemy vs. Supabase Auth & Runtime Integration Decision (Approach A Selected)

- **Critical distinction:** Supabase Auth handles student authentication and issues JWTs, whereas SQLAlchemy creates server-side PostgreSQL connections and sessions. A SQLAlchemy session does **not** automatically inherit the authenticated student's JWT identity, and validating a JWT in FastAPI does **not** automatically establish `auth.uid()` for PostgreSQL RLS. Merely using SQLAlchemy for student data access does **not** guarantee student-level row isolation.
- **Selected strategy — Approach A (Supabase user-scoped & privileged clients):**
  - **Path A (student-scoped):** Per-request Supabase client (`apps/api/app/core/supabase.py`) initialized with `SUPABASE_PUBLISHABLE_KEY` and the backend-verified student JWT (`persist_session=False`, `auto_refresh_token=False`), relying on PostgreSQL RLS for student row isolation with zero connection-pool identity-leak risk.
  - **Path B (privileged server-side):** Separately initialized Supabase client using `SUPABASE_SECRET_KEY` (never attaching a student JWT), restricted strictly to the approved Path B workflows with mandatory FastAPI ownership/authorization checks.
  - **SQLAlchemy boundary:** SQLAlchemy and Alembic remain the database migration foundation. SQLAlchemy sessions must **not** be used for student-scoped runtime requests unless an explicitly verified transaction-local RLS context (`SET LOCAL`) is implemented and tested.
- **Migration responsibilities:** Alembic (`apps/api/alembic/versions/`) is the single migration system, SQLAlchemy handles migration metadata and future non-RLS-bypassing database utilities, and Supabase provides hosted PostgreSQL and Supabase Auth. Migrations must run with an appropriately restricted migration credential and must **never** execute automatically during normal API startup.

### 6.4 Sensitive Student Data & Minimization

- **Collected:** Name, education level (10th/12th), optional board/stream, subject marks, self-described strengths/weaknesses/interests/skills/challenges/preferences, and discovery answers.
- **Not collected:** Date of birth, government IDs, phone numbers, home addresses, school roll numbers, or clinical/psychological profiles.

---

## 7. Data-Flow Examples

### Example A: 10th-Standard Student Choosing a Stream/Pathway
1. Student signs up via Supabase Auth → `student_profiles` row created (`current_education_level = '10th'`).
2. Student enters 10th board details in `academic_records` (`education_level = '10th'`, `stream = NULL`) and subject marks in `subject_marks`.
3. Student adds strengths, weaknesses, interests, skills, challenges, and preferences in `student_attributes`.
4. Student starts a discovery session → `discovery_sessions` row (`education_level = '10th'`, `status = 'in_progress'`, `max_questions = 10`).
5. Backend generates 5–10 adaptive questions in `discovery_questions` (`question_order` 1..N); student answers and optionally edits earlier answers while `in_progress`, then completes the session (`status = 'completed'`, `completed_at = now()`). Answers are now locked.
6. AI recommendation service inserts an immutable `recommendation_runs` row and `recommendation_items` rows (`primary` and `alternative` 10th pathways with `title_snapshot`, grounded `explanation`, and `aligned_factors`).
7. Student bookmarks preferred pathways in `saved_courses` and explores linked careers via `course_careers` → `careers`.

### Example B: 12th-Standard Student Choosing an Undergraduate Course & Career
1. Student updates `student_profiles` (`current_education_level = '12th'`) and adds a new `academic_records` row (`education_level = '12th'`, `stream = 'Science'`) with 12th `subject_marks` (preserving their earlier 10th record).
2. Student starts a new `discovery_sessions` row (`education_level = '12th'`, linked to the 12th `academic_record_id`), leaving prior 10th sessions intact.
3. After completing 5–10 adaptive questions, the backend inserts a new immutable `recommendation_runs` row with `recommendation_items` pointing to `primary` and `alternative` undergraduate `courses`, valid `specializations` of those courses, and associated `careers`.
4. Student saves favorite courses in `saved_courses` and target roles in `saved_careers`.

---

## 8. Design Decisions, Trade-Offs & Remaining Limitations

### Key Design Decisions
1. **Single `courses` table for 10th pathways and 12th undergraduate courses (`target_education_level`):** Avoids duplicating specialization, recommendation, and bookmark join tables while cleanly separating 10th and 12th queries.
2. **Normalized `student_attributes` instead of JSONB arrays:** Enables clean CRUD, deduplication, and structured querying by `attribute_type`.
3. **Selective use of `JSONB`:** Restricted to genuinely variable structures (`discovery_questions.options`, `discovery_questions.selected_options`, `careers.typical_roles`, `recommendation_items.aligned_factors`).
4. **Immutable recommendation history + snapshots:** `title_snapshot` and `summary_snapshot` preserve historical accuracy even if catalog titles/summaries are refined later.

### Remaining Design Limitations (To Enforce in Migrations or Application Layer)
1. **Cross-table `education_level` alignment & completed-session check:** Composite FKs enforce ownership at the database layer, while `recommendation_runs.education_level == discovery_sessions.education_level` and `discovery_sessions.status == 'completed'` should be enforced both in FastAPI (Path B) and via a `BEFORE INSERT` trigger on `recommendation_runs` so even `service_role` writes cannot violate them.
2. **Minimum answered questions before completion:** The database enforces `question_order BETWEEN 1 AND 10` and `question_order <= max_questions`; product-specific minimum answered-question thresholds (e.g., at least 5 answered questions before marking `completed`) will be enforced in FastAPI and optionally in the `discovery_sessions` completion trigger.
3. **Catalog retirement vs. historical visibility:** Because `courses` RLS filters `is_active = true` for general browsing, historical `recommendation_items` rely on `title_snapshot` and `summary_snapshot` so retired catalog items remain readable in past recommendations without exposing retired entries in active catalog searches.
