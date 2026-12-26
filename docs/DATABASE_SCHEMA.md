# CareerLens Database Architecture & Schema Design

> **Status:** Design specification (Phase 1, Task 7). No SQL migrations or Supabase tables have been created yet. This document is the blueprint for upcoming Supabase migrations in `supabase/`.

## 1. Design Goals & Principles

CareerLens uses **Supabase (PostgreSQL + Supabase Auth)** as its system of record, accessed through the **FastAPI** backend (`apps/api/`). The schema is designed around five core principles:

1. **Normalized relational core:** Avoid duplicating student profile, academic, or catalog data across tables.
2. **UUID primary keys:** Aligns with [API_CONTRACT.md](./API_CONTRACT.md) and Supabase Auth (`auth.users.id`).
3. **History preservation:** Students can complete multiple discovery sessions and generate multiple recommendation runs without overwriting past results.
4. **No artificial psychometrics:** Discovery sessions capture student reflections and answers without assigning marks, pass/fail outcomes, artificial aptitude scores, or psychological diagnoses.
5. **Defense-in-depth security:** Every table uses PostgreSQL Row-Level Security (RLS) paired with FastAPI JWT verification. Sensitive student data is minimized to only what is needed for career guidance.

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    AUTH_USERS ||--|| STUDENT_PROFILES : "1:1 identity"
    STUDENT_PROFILES ||--o{ STUDENT_ATTRIBUTES : "has"
    STUDENT_PROFILES ||--o{ ACADEMIC_RECORDS : "has"
    ACADEMIC_RECORDS ||--o{ SUBJECT_MARKS : "contains"

    STUDENT_PROFILES ||--o{ DISCOVERY_SESSIONS : "starts"
    ACADEMIC_RECORDS |o--o{ DISCOVERY_SESSIONS : "informs"
    DISCOVERY_SESSIONS ||--o{ DISCOVERY_QUESTIONS : "asks (1..10)"

    DISCOVERY_SESSIONS ||--o{ RECOMMENDATION_RUNS : "produces"
    STUDENT_PROFILES ||--o{ RECOMMENDATION_RUNS : "owns"
    RECOMMENDATION_RUNS ||--o{ RECOMMENDATION_ITEMS : "contains"

    COURSES ||--o{ SPECIALIZATIONS : "offers"
    COURSES ||--o{ COURSE_CAREERS : "leads_to"
    SPECIALIZATIONS |o--o{ COURSE_CAREERS : "narrows"
    CAREERS ||--o{ COURSE_CAREERS : "mapped_from"

    COURSES |o--o{ RECOMMENDATION_ITEMS : "recommended"
    SPECIALIZATIONS |o--o{ RECOMMENDATION_ITEMS : "recommended"
    CAREERS |o--o{ RECOMMENDATION_ITEMS : "recommended"

    STUDENT_PROFILES ||--o{ SAVED_COURSES : "bookmarks"
    COURSES ||--o{ SAVED_COURSES : "bookmarked_by"
    SPECIALIZATIONS |o--o{ SAVED_COURSES : "optional_focus"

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
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last update timestamp |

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
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last update timestamp |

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
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last update timestamp |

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
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last update timestamp |

- **Unique Index:** `UNIQUE (academic_record_id, lower(subject_name))` ensures one entry per subject per academic record.

---

### 4.3 Adaptive Discovery Sessions & Questions

#### `discovery_sessions`
Tracks each adaptive discovery session while preserving all historical sessions.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Session ID |
| `student_id` | `UUID` | `NOT NULL`, `FK -> student_profiles(id) ON DELETE CASCADE` | Owner student |
| `academic_record_id` | `UUID` | `NULL`, `FK -> academic_records(id) ON DELETE SET NULL` | Academic context used for this session |
| `education_level` | `TEXT` | `NOT NULL`, `CHECK (IN ('10th', '12th'))` | Education level at session time |
| `status` | `TEXT` | `NOT NULL DEFAULT 'in_progress'`, `CHECK (IN ('in_progress', 'completed', 'abandoned'))` | Session lifecycle state |
| `max_questions` | `SMALLINT` | `NOT NULL DEFAULT 10`, `CHECK (max_questions BETWEEN 5 AND 10)` | Target upper bound (5–10, max 10) |
| `started_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Session start time |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | Completion timestamp |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last update timestamp |

- **Check Constraint:** `CHECK (completed_at IS NULL OR status = 'completed')`.
- **History Guarantee:** Starting a new session inserts a new row; previous completed sessions remain immutable for reference.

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
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last update timestamp |

- **Unique Constraint:** `UNIQUE (session_id, question_order)` guarantees strict ordering and enforces the maximum of 10 questions per session.
- **Editing Answers:** While a session is `in_progress`, students can edit previous answers by updating `answer_text` / `selected_options`, `answered_at`, and `updated_at` on the corresponding row.
- **No Grading:** Deliberately excludes marks, pass/fail columns, or diagnostic labels.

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
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last update timestamp |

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
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last update timestamp |

- **Unique Constraint:** `UNIQUE (course_id, slug)`.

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
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last update timestamp |

#### `course_careers`
Many-to-many mapping linking courses (and optional specializations) to resulting career opportunities.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Mapping ID |
| `course_id` | `UUID` | `NOT NULL`, `FK -> courses(id) ON DELETE CASCADE` | Course/pathway |
| `specialization_id` | `UUID` | `NULL`, `FK -> specializations(id) ON DELETE CASCADE` | Optional specialization |
| `career_id` | `UUID` | `NOT NULL`, `FK -> careers(id) ON DELETE CASCADE` | Career opportunity |
| `relevance_note` | `TEXT` | `NULL` | Brief explanation of how the course connects to the career |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |

- **Unique Index:** `UNIQUE (course_id, COALESCE(specialization_id, '00000000-0000-0000-0000-000000000000'::uuid), career_id)`.

---

### 4.5 Personalized Recommendations

#### `recommendation_runs`
Captures each recommendation generation event tied to a discovery session, preserving full recommendation history.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Run ID |
| `session_id` | `UUID` | `NOT NULL`, `FK -> discovery_sessions(id) ON DELETE CASCADE` | Source discovery session |
| `student_id` | `UUID` | `NOT NULL`, `FK -> student_profiles(id) ON DELETE CASCADE` | Owner student |
| `education_level` | `TEXT` | `NOT NULL`, `CHECK (IN ('10th', '12th'))` | Stage for which recommendations were generated |
| `summary` | `TEXT` | `NOT NULL` | High-level personalized guidance summary |
| `ai_provider` | `TEXT` | `NULL` | Provider identifier (for observability, provider-independent) |
| `model_name` | `TEXT` | `NULL` | Model identifier used for generation |
| `prompt_version` | `TEXT` | `NULL` | Internal prompt template version |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Generation timestamp |

#### `recommendation_items`
Individual primary and alternative recommendations within a `recommendation_runs` record.

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Item ID |
| `run_id` | `UUID` | `NOT NULL`, `FK -> recommendation_runs(id) ON DELETE CASCADE` | Parent recommendation run |
| `recommendation_tier` | `TEXT` | `NOT NULL`, `CHECK (IN ('primary', 'alternative'))` | Main vs. alternative pathway |
| `rank_order` | `SMALLINT` | `NOT NULL`, `CHECK (rank_order >= 1)` | Display order within tier |
| `course_id` | `UUID` | `NULL`, `FK -> courses(id) ON DELETE RESTRICT` | Recommended pathway/course |
| `specialization_id` | `UUID` | `NULL`, `FK -> specializations(id) ON DELETE RESTRICT` | Optional specialization |
| `career_id` | `UUID` | `NULL`, `FK -> careers(id) ON DELETE RESTRICT` | Optional associated career |
| `title_snapshot` | `TEXT` | `NOT NULL` | Human-readable title at recommendation time |
| `explanation` | `TEXT` | `NOT NULL` | Clear explanation grounded in student profile and answers |
| `aligned_factors` | `JSONB` | `NULL` | Structured list of cited strengths, interests, and subjects (no artificial scores) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Creation timestamp |

- **Check Constraint:** `CHECK (course_id IS NOT NULL OR specialization_id IS NOT NULL OR career_id IS NOT NULL)`.
- **Unique Constraint:** `UNIQUE (run_id, recommendation_tier, rank_order)`.
- **Deletion Behavior:** `ON DELETE RESTRICT` on catalog FKs prevents accidental deletion of catalog items referenced by historical recommendations (use `is_active = false` to retire catalog entries).

---

### 4.6 Saved Courses & Careers

#### `saved_courses`
| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Bookmark ID |
| `student_id` | `UUID` | `NOT NULL`, `FK -> student_profiles(id) ON DELETE CASCADE` | Owner student |
| `course_id` | `UUID` | `NOT NULL`, `FK -> courses(id) ON DELETE CASCADE` | Bookmarked course/pathway |
| `specialization_id` | `UUID` | `NULL`, `FK -> specializations(id) ON DELETE SET NULL` | Optional saved specialization |
| `notes` | `TEXT` | `NULL` | Optional personal note |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Bookmark timestamp |

- **Unique Constraint:** `UNIQUE (student_id, course_id)`.

#### `saved_careers`
| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| `id` | `UUID` | `PK DEFAULT gen_random_uuid()` | Bookmark ID |
| `student_id` | `UUID` | `NOT NULL`, `FK -> student_profiles(id) ON DELETE CASCADE` | Owner student |
| `career_id` | `UUID` | `NOT NULL`, `FK -> careers(id) ON DELETE CASCADE` | Bookmarked career |
| `notes` | `TEXT` | `NULL` | Optional personal note |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Bookmark timestamp |

- **Unique Constraint:** `UNIQUE (student_id, career_id)`.

---

## 5. Indexing Strategy

Beyond primary keys and unique constraints, create targeted B-tree indexes for the primary query paths:

| Table | Index | Purpose |
| --- | --- | --- |
| `student_attributes` | `(student_id, attribute_type)` | Fetch strengths/weaknesses/interests/skills for a student |
| `academic_records` | `(student_id, education_level)` | Retrieve a student's 10th/12th academic history |
| `subject_marks` | `(academic_record_id)` | Join subject marks and support RLS parent lookup |
| `discovery_sessions` | `(student_id, created_at DESC)` | List a student's discovery history newest-first |
| `discovery_questions` | `(session_id, question_order)` | Ordered Q&A retrieval and RLS parent lookup |
| `recommendation_runs` | `(student_id, created_at DESC)` and `(session_id)` | List recommendation history and lookup by session |
| `recommendation_items` | `(run_id, recommendation_tier, rank_order)` | Fetch primary/alternative items in order and support RLS |
| `courses` | `(target_education_level, is_active)` | Filter active pathways/courses for 10th vs. 12th |
| `specializations` | `(course_id, is_active)` | List active specializations for a course |
| `course_careers` | `(course_id)` and `(career_id)` | Bidirectional course-to-career exploration |
| `saved_courses` | `(student_id, created_at DESC)` | List student's saved courses |
| `saved_careers` | `(student_id, created_at DESC)` | List student's saved careers |

---

## 6. Supabase Row-Level Security (RLS) Architecture

RLS will be **enabled on every table** in the `public` schema. Default PostgreSQL behavior with RLS enabled is deny-all unless an explicit policy permits access.

### 6.1 Policy Matrix

| Table | Access Pattern | RLS Policy Logic |
| --- | --- | --- |
| `student_profiles` | Owner CRUD | `id = auth.uid()` |
| `student_attributes`, `academic_records`, `discovery_sessions`, `recommendation_runs`, `saved_courses`, `saved_careers` | Owner CRUD | `student_id = auth.uid()` |
| `subject_marks` | Inherited via `academic_records` | `EXISTS (SELECT 1 FROM academic_records ar WHERE ar.id = subject_marks.academic_record_id AND ar.student_id = auth.uid())` |
| `discovery_questions` | Inherited via `discovery_sessions` | `EXISTS (SELECT 1 FROM discovery_sessions ds WHERE ds.id = discovery_questions.session_id AND ds.student_id = auth.uid())` |
| `recommendation_items` | Inherited via `recommendation_runs` | `EXISTS (SELECT 1 FROM recommendation_runs rr WHERE rr.id = recommendation_items.run_id AND rr.student_id = auth.uid())` |
| `courses`, `specializations`, `careers`, `course_careers` | Read-only for authenticated users; writes restricted | `SELECT` for `authenticated` where `is_active = true` (or all active catalog links). No `INSERT`/`UPDATE`/`DELETE` policies for `anon` or `authenticated` — writes are restricted to trusted migrations or server-side admin operations. |

### 6.2 How FastAPI Authentication and Supabase RLS Work Together

1. **Authentication:** The Next.js frontend (`apps/web/`) authenticates users via Supabase Auth and receives a signed JWT access token.
2. **API Request:** For protected requests, the frontend sends `Authorization: Bearer <supabase_access_token>` to FastAPI (`apps/api/`).
3. **Backend Verification:** FastAPI validates the JWT signature, issuer, audience, and expiration, and extracts the verified `sub` claim as `student_id`—never trusting a client-supplied user ID.
4. **Database Enforcement (Defense in Depth):**
   - For user-scoped reads and writes, FastAPI executes queries under the authenticated user's JWT context so Supabase RLS independently enforces row-level ownership at the database layer.
   - The Supabase `service_role` key is **never** exposed to `apps/web/` or returned in any API response; it is reserved strictly for trusted backend administrative workflows (e.g., catalog seeding or migrations).

### 6.3 Sensitive Student Data & Minimization

- **Collected:** Name, education level (10th/12th), optional board/stream, subject marks, self-described strengths/weaknesses/interests/skills, and discovery answers.
- **Not collected:** Date of birth, government IDs, phone numbers, home addresses, school roll numbers, or clinical/psychological profiles.
- **Retention & Deletion:** Deleting a student's `auth.users` account cascades cleanly across all personal tables via `ON DELETE CASCADE`.

---

## 7. Data-Flow Examples

### Example A: 10th-Standard Student Choosing a Stream/Pathway
1. Student signs up via Supabase Auth → `student_profiles` row created (`current_education_level = '10th'`).
2. Student enters 10th board details in `academic_records` (`education_level = '10th'`, `stream = NULL`) and subject marks in `subject_marks` (Mathematics, Science, Social Studies, English).
3. Student adds strengths, weaknesses, and interests in `student_attributes`.
4. Student starts a discovery session → `discovery_sessions` row (`education_level = '10th'`, `status = 'in_progress'`, `max_questions = 10`).
5. Backend generates 5–10 adaptive questions in `discovery_questions` (`question_order` 1..N); student answers and optionally edits earlier answers before completing the session (`status = 'completed'`).
6. AI recommendation service generates a `recommendation_runs` row and `recommendation_items` rows:
   - `primary`: `courses` where `target_education_level = '10th'` (e.g., Science PCM, Commerce with Math) with grounded `explanation` and `aligned_factors`.
   - `alternative`: Diploma or Humanities pathways.
7. Student bookmarks preferred pathways in `saved_courses` and explores linked careers via `course_careers` → `careers`.

### Example B: 12th-Standard Student Choosing an Undergraduate Course & Career
1. Student updates `student_profiles` (`current_education_level = '12th'`) and adds a new `academic_records` row (`education_level = '12th'`, `stream = 'Science'`) with 12th `subject_marks` (preserving their earlier 10th record if present).
2. Student starts a new `discovery_sessions` row (`education_level = '12th'`, linked to the 12th `academic_record_id`), leaving any prior 10th-standard sessions intact.
3. After completing 5–10 adaptive questions, the backend creates a new `recommendation_runs` row with `recommendation_items` pointing to:
   - `primary` and `alternative` undergraduate `courses` (`target_education_level = '12th'`), specific `specializations`, and associated `careers`.
4. Student saves favorite courses in `saved_courses` and target roles in `saved_careers`.

---

## 8. Key Design Decisions & Trade-Offs

1. **Single `courses` table for 10th pathways and 12th undergraduate courses (`target_education_level`):**
   - *Why:* Both 10th streams/diplomas and 12th degrees share identical catalog metadata, specialization hierarchies, recommendation linking, and bookmarking. Keeping them in one table avoids duplicate join tables (`saved_pathways` vs. `saved_courses`) while `target_education_level` cleanly separates 10th and 12th queries.
2. **Normalized `student_attributes` instead of JSONB arrays on `student_profiles`:**
   - *Why:* Enables clean CRUD, deduplication via unique indexes, and structured querying by `attribute_type` without rewriting the entire profile row.
3. **Selective use of `JSONB`:**
   - Restricted to genuinely variable structures (`discovery_questions.options`, `discovery_questions.selected_options`, `careers.typical_roles`, `recommendation_items.aligned_factors`). All relational links, ownership keys, and filterable fields remain strongly typed SQL columns.
4. **Immutable `recommendation_runs` + `title_snapshot`:**
   - Preserves historical accuracy even if catalog titles are later refined, while `ON DELETE RESTRICT` protects catalog integrity.
5. **Deferred AI chat history:**
   - Keeping `ai_conversations` / `ai_messages` out of the initial MVP avoids premature complexity while `student_profiles.id` and `recommendation_runs.id` provide clean foreign-key anchor points when chat is added later.
