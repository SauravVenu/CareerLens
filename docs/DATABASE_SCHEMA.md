# CareerLens Database Architecture & Schema Design

> **Status:** Design specification (Phase 1, Task 7 — updated after architecture & security review). No SQL migrations or Supabase tables have been created yet. This document is the blueprint for upcoming Supabase migrations in `supabase/`.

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
Normalized list of a student's strengths, weaknesses, interests, and skills.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Attribute ID |
| `student_id` | `UUID` | `NOT NULL`, `FK -> student_profiles(id) ON DELETE CASCADE` | Owner student |
| `attribute_type` | `TEXT` | `NOT NULL`, `CHECK (IN ('strength', 'weakness', 'interest', 'skill'))` | Category |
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
| `question_order <= session.max_questions` | **Trigger (`BEFORE INSERT` on `discovery_questions`):** Validates against parent `discovery_sessions.max_questions` |
| `completed_at` present iff `status = 'completed'` | **DB Constraint:** `CHECK ((status = 'completed' AND completed_at IS NOT NULL) OR (status <> 'completed' AND completed_at IS NULL))` |
| Students can edit ONLY their answers (`answer_text`, `selected_options`, `answered_at`) while `in_progress` | **Column Privileges:** `REVOKE UPDATE ON discovery_questions FROM authenticated; GRANT UPDATE (answer_text, selected_options, answered_at) ON discovery_questions TO authenticated;` **+ RLS (`UPDATE`):** requires parent `student_id = auth.uid() AND status = 'in_progress'` **+ Trigger (`BEFORE UPDATE`):** blocks changes to `prompt_text`, `question_type`, `options`, `question_order`, `session_id` and blocks edits when `status <> 'in_progress'` |
| Only trusted backend can create adaptive questions | **Privileges & RLS:** `INSERT` on `discovery_questions` is denied to `authenticated`/`anon`; FastAPI creates questions via a trusted server-side operation after verifying the student's JWT |
| Students cannot tamper with `max_questions`, `education_level`, `status`, or `completed_at` | **Privileges:** `REVOKE INSERT, UPDATE, DELETE ON discovery_sessions FROM authenticated;` (students have `SELECT` only; FastAPI manages session creation and lifecycle transitions) **+ Trigger (`BEFORE UPDATE` on `discovery_sessions`):** locks `student_id`, `education_level`, `max_questions`, and `started_at`; allows only `in_progress -> completed` or `in_progress -> abandoned`; auto-sets `completed_at = now()` on completion; blocks all updates once `completed` or `abandoned` |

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
| `student_attributes` | `(student_id, attribute_type)` | Fetch strengths/weaknesses/interests/skills |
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

RLS is **enabled on every table** in the `public` schema (default deny-all). Because RLS enforces **row-level** access only, it is paired with **table/column-level SQL privileges (`GRANT`/`REVOKE`)** and **database triggers** where column immutability or lifecycle rules apply. Policies below apply to the `authenticated` role; `anon` has no access to personal tables.

### 6.1 Operation-Specific RLS & Privilege Matrix

| Table | `SELECT` | `INSERT` (`WITH CHECK`) | `UPDATE` (`USING` / `WITH CHECK` & Columns) | `DELETE` |
| --- | --- | --- | --- | --- |
| `student_profiles` | `id = auth.uid()` | `id = auth.uid()` | `id = auth.uid()` / `id = auth.uid()` (cannot change `id`) | Denied (managed via `auth.users` deletion) |
| `student_attributes` | `student_id = auth.uid()` | `student_id = auth.uid()` | `student_id = auth.uid()` / `student_id = auth.uid()` | `student_id = auth.uid()` |
| `academic_records` | `student_id = auth.uid()` | `student_id = auth.uid()` | `student_id = auth.uid()` / `student_id = auth.uid()` | `student_id = auth.uid()` |
| `subject_marks` | Parent `academic_records.student_id = auth.uid()` | Parent `academic_records.student_id = auth.uid()` | Parent `academic_records.student_id = auth.uid()` (both) | Parent `academic_records.student_id = auth.uid()` |
| `discovery_sessions` | `student_id = auth.uid()` | **Denied to `authenticated`** (trusted backend only) | **Denied to `authenticated`** (trusted backend transitions `in_progress -> completed/abandoned`; trigger locks terminal states & immutable fields) | **Denied** (preserves discovery history) |
| `discovery_questions` | Parent `discovery_sessions.student_id = auth.uid()` | **Denied to `authenticated`** (trusted backend creates adaptive questions) | Parent `student_id = auth.uid() AND status = 'in_progress'` (both); **column-restricted** to `answer_text`, `selected_options`, `answered_at` only | **Denied** (preserves session integrity) |
| `recommendation_runs` | `student_id = auth.uid()` | **Denied to `authenticated`/`anon`** (`REVOKE INSERT`; trusted backend `service_role` only after verifying JWT, session ownership, `status = 'completed'`, and `education_level` match) | **Denied** (no policy + `REVOKE UPDATE` + `BEFORE UPDATE` immutability trigger) | **Denied** (no policy + `REVOKE DELETE`; cascades only on `auth.users` deletion) |
| `recommendation_items` | Parent `recommendation_runs.student_id = auth.uid()` | **Denied to `authenticated`/`anon`** (`REVOKE INSERT`; trusted backend `service_role` only within the same run after validating catalog & course/specialization links) | **Denied** (no policy + `REVOKE UPDATE` + `BEFORE UPDATE` immutability trigger) | **Denied** (no policy + `REVOKE DELETE`; cascades only on `auth.users` deletion) |
| `saved_courses` | `student_id = auth.uid()` | `student_id = auth.uid()` | `student_id = auth.uid()` / `student_id = auth.uid()` | `student_id = auth.uid()` |
| `saved_careers` | `student_id = auth.uid()` | `student_id = auth.uid()` | `student_id = auth.uid()` / `student_id = auth.uid()` | `student_id = auth.uid()` |
| `courses`, `specializations`, `careers` | `is_active = true` | **Denied** (admin/migrations only) | **Denied** (admin/migrations only) | **Denied** (admin/migrations only) |
| `course_careers` | Active parent `course` and `career` | **Denied** (admin/migrations only) | **Denied** (admin/migrations only) | **Denied** (admin/migrations only) |

### 6.2 Two Distinct Database Access Paths

CareerLens separates database access into two explicit paths so that students cannot bypass backend workflows (e.g., forging recommendations or altering discovery session state) while keeping normal student CRUD protected by RLS.

#### Path A: Normal Student Operations (User JWT Context + RLS)
Used for: `student_profiles`, `student_attributes`, `academic_records`, `subject_marks`, `saved_courses`, `saved_careers`, reading `discovery_sessions` / `discovery_questions` / `recommendation_runs` / `recommendation_items`, reading active catalog tables, and editing student answers (`answer_text`, `selected_options`, `answered_at`) on `discovery_questions` while `status = 'in_progress'`.

1. The Next.js frontend (`apps/web/`) authenticates via Supabase Auth and sends `Authorization: Bearer <supabase_access_token>` to FastAPI (`apps/api/`). `apps/web/` holds only the public anon key—**never** `service_role` credentials.
2. FastAPI validates the JWT signature, issuer, audience, and expiration, and derives `student_id` exclusively from the verified `sub` claim.
3. FastAPI executes these queries under the authenticated user's JWT context (`authenticated` role). PostgreSQL RLS enforces row-level ownership and least-privilege table/column `GRANT`s restrict writable columns.

#### Path B: Trusted Backend Operations (Server-Only `service_role` Client in FastAPI)
Used strictly for five backend-controlled workflows where `authenticated` and `anon` have **no write privileges**:
1. Creating `discovery_sessions`.
2. Inserting adaptive `discovery_questions`.
3. Transitioning `discovery_sessions.status` (`in_progress -> completed` or `abandoned`).
4. Generating and persisting `recommendation_runs` and `recommendation_items`.
5. Administrative catalog mutations (`courses`, `specializations`, `careers`, `course_careers`).

**Architectural Choice & Rationale:**
CareerLens uses a **server-only `service_role` database client inside FastAPI** rather than exposing `SECURITY DEFINER` RPC functions to `authenticated` callers. This keeps AI orchestration, session-completion validation, and recommendation persistence in one testable Python service layer (`apps/api/`) without expanding the public PostgREST RPC attack surface.

**Critical Security Guarantees for Path B:**
- **RLS is bypassed by `service_role`:** We **never** rely on RLS to protect Path B queries.
- **Mandatory FastAPI pre-checks:** Before every student-triggered Path B write, FastAPI verifies the caller's Supabase JWT and explicitly checks ownership (`session.student_id == verified_sub`), lifecycle state (`session.status == 'completed'` for recommendations), `education_level` consistency, and valid catalog/specialization pairings.
- **Database-level backstops remain active:** Even under `service_role`, PostgreSQL **constraints, composite foreign keys, and `BEFORE INSERT`/`BEFORE UPDATE` triggers** still execute—enforcing `(session_id, student_id)` ownership, `(specialization_id, course_id)` consistency, `question_order <= max_questions`, terminal session immutability, and recommendation immutability (`recommendation_runs` / `recommendation_items` cannot be updated once inserted).
- **Strict credential isolation:** `SUPABASE_SERVICE_ROLE_KEY` exists only in `apps/api/` server environment variables and is never exposed to `apps/web/`, client bundles, logs, or API responses.

### 6.3 Sensitive Student Data & Minimization

- **Collected:** Name, education level (10th/12th), optional board/stream, subject marks, self-described strengths/weaknesses/interests/skills, and discovery answers.
- **Not collected:** Date of birth, government IDs, phone numbers, home addresses, school roll numbers, or clinical/psychological profiles.

---

## 7. Data-Flow Examples

### Example A: 10th-Standard Student Choosing a Stream/Pathway
1. Student signs up via Supabase Auth → `student_profiles` row created (`current_education_level = '10th'`).
2. Student enters 10th board details in `academic_records` (`education_level = '10th'`, `stream = NULL`) and subject marks in `subject_marks`.
3. Student adds strengths, weaknesses, and interests in `student_attributes`.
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
