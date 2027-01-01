"""Pure Python deterministic adaptive question-selection engine for CareerLens Stage 6.

Design principles:
- Pure, side-effect-free scoring and selection with zero database dependencies.
- Transparent, explainable additive scoring:
    * +40 points: uncovered discovery dimension
    * +30 points: matching branch trigger tags from previous concrete answers
    * +15 points: matching student profile, attribute, or academic stream/subject tags
    * + template.base_priority
- Deterministic tie-breaking across dimensions and question keys.
- Deterministic escape-option handling ('not_sure', 'other', 'explore_something_else'):
    * Escape-only selections emit no narrow domain branch tags, steering toward uncovered
      dimensions and broad exploratory questions rather than ungrounded follow-ups.
    * Mixed concrete + escape selections in multi-choice questions preserve concrete
      selections as primary branch signals and record escape selections as secondary
      exploration metadata without contradictory branching.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass

from app.schemas.academics import AcademicRecordResponse
from app.schemas.discovery import (
    DISCOVERY_DIMENSIONS,
    MIN_DISCOVERY_QUESTIONS,
    DiscoveryDimension,
    DiscoveryProgressResponse,
    DiscoveryQuestionResponse,
    DiscoveryQuestionType,
    DiscoverySessionStatus,
)
from app.schemas.profile import (
    AttributeType,
    EducationLevel,
    StudentAttributeResponse,
    StudentProfileResponse,
)
from app.services.discovery_question_bank import (
    QUESTION_BANK,
    QUESTION_BANK_BY_KEY,
    QuestionTemplate,
)

UNCOVERED_DIMENSION_POINTS = 40
BRANCH_MATCH_POINTS = 30
PROFILE_CONTEXT_POINTS = 15

_TOKEN_SPLIT_RE = re.compile(r"[^a-z0-9]+")
_DIMENSION_ORDER: dict[str, int] = {dim: idx for idx, dim in enumerate(DISCOVERY_DIMENSIONS)}


def _tokenize_phrase(text: str) -> tuple[str, ...]:
    """Normalize text into lowercase alphanumeric word tokens."""
    return tuple(tok for tok in _TOKEN_SPLIT_RE.split(text.lower()) if tok)


@dataclass(frozen=True, slots=True)
class StudentAttributeSignal:
    """Normalized attribute entry from student_attributes."""

    attribute_type: AttributeType
    label: str
    notes: str | None = None


@dataclass(frozen=True, slots=True)
class StudentDiscoveryContext:
    """Immutable snapshot of a student's profile, attributes, and academic context."""

    education_level: EducationLevel
    board_or_curriculum: str | None = None
    self_description: str | None = None
    attributes: tuple[StudentAttributeSignal, ...] = ()
    academic_streams: tuple[str, ...] = ()
    academic_subjects: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class TranscriptQuestionSignal:
    """Pure representation of a persisted session question and any submitted answer."""

    question_order: int
    question_key: str | None
    dimension: DiscoveryDimension | None
    question_type: DiscoveryQuestionType
    selected_options: tuple[str, ...] = ()
    answer_text: str | None = None
    is_answered: bool = False


@dataclass(frozen=True, slots=True)
class ExtractedTranscriptSignals:
    """Signals deterministically derived from a discovery session's transcript so far."""

    asked_question_keys: frozenset[str]
    covered_dimensions: tuple[DiscoveryDimension, ...]
    active_branch_tags: frozenset[str]
    unlocked_followup_keys: frozenset[str]
    escape_only_tags: frozenset[str]
    secondary_exploration_tags: frozenset[str]
    pivoted_question_keys: frozenset[str]


@dataclass(frozen=True, slots=True)
class ScoredQuestionCandidate:
    """Explainable score breakdown for an eligible candidate question template."""

    template: QuestionTemplate
    total_score: int
    base_priority: int
    uncovered_dimension_bonus: int
    branch_match_bonus: int
    profile_context_bonus: int
    matched_branch_tags: tuple[str, ...]
    matched_context_tags: tuple[str, ...]


def build_student_discovery_context(
    *,
    profile: StudentProfileResponse,
    attributes: Sequence[StudentAttributeResponse] = (),
    academic_records: Sequence[AcademicRecordResponse] = (),
) -> StudentDiscoveryContext:
    """Construct a pure StudentDiscoveryContext from existing profile/academic service DTOs."""
    attr_signals = tuple(
        StudentAttributeSignal(
            attribute_type=attr.attribute_type,
            label=attr.label,
            notes=attr.notes,
        )
        for attr in attributes
    )
    streams: list[str] = []
    subjects: list[str] = []
    for record in academic_records:
        if record.stream and record.stream.strip():
            streams.append(record.stream.strip())
        for subj in record.subjects:
            if subj.subject_name and subj.subject_name.strip():
                subjects.append(subj.subject_name.strip())

    return StudentDiscoveryContext(
        education_level=profile.current_education_level,
        board_or_curriculum=profile.board_or_curriculum,
        self_description=profile.self_description,
        attributes=attr_signals,
        academic_streams=tuple(streams),
        academic_subjects=tuple(subjects),
    )


def build_transcript_signals_from_questions(
    questions: Sequence[DiscoveryQuestionResponse],
) -> tuple[TranscriptQuestionSignal, ...]:
    """Convert persisted DiscoveryQuestionResponse items into pure TranscriptQuestionSignals."""
    ordered = sorted(questions, key=lambda q: q.question_order)
    return tuple(
        TranscriptQuestionSignal(
            question_order=q.question_order,
            question_key=q.question_key,
            dimension=q.dimension,
            question_type=q.question_type,
            selected_options=tuple(q.selected_options or ()),
            answer_text=q.answer_text,
            is_answered=q.is_answered,
        )
        for q in ordered
    )


def extract_transcript_signals(
    transcript: Sequence[TranscriptQuestionSignal],
    *,
    question_bank_by_key: dict[str, QuestionTemplate] | None = None,
) -> ExtractedTranscriptSignals:
    """Extract asked keys, covered dimensions, branch signals, and escape signals.

    Escape-option rules:
    - If a choice answer includes concrete options alongside an escape option
      (e.g., multi_choice ['build_apps_or_devices', 'not_sure']), concrete option
      signal_tags are preserved in active_branch_tags and escape tags are recorded
      solely in secondary_exploration_tags without suppressing concrete branching.
    - If a choice answer selects ONLY escape option(s), no narrow domain/branch tags
      are added to active_branch_tags; escape tags are recorded in escape_only_tags.
    """
    bank_lookup = question_bank_by_key if question_bank_by_key is not None else QUESTION_BANK_BY_KEY

    asked_keys: set[str] = set()
    covered_dims_seen: set[DiscoveryDimension] = set()
    active_branch_tags: set[str] = set()
    unlocked_followups: set[str] = set()
    escape_only_tags: set[str] = set()
    secondary_exploration_tags: set[str] = set()
    pivoted_keys: set[str] = set()

    for item in sorted(transcript, key=lambda q: q.question_order):
        if item.question_key:
            asked_keys.add(item.question_key)

        if not item.is_answered:
            continue

        resolved_dim = item.dimension
        template = bank_lookup.get(item.question_key) if item.question_key else None
        if resolved_dim is None and template is not None:
            resolved_dim = template.dimension

        if resolved_dim in _DIMENSION_ORDER:
            covered_dims_seen.add(resolved_dim)

        if template is None or template.question_type == "open_text":
            continue

        option_map = {opt.id: opt for opt in template.options}
        chosen_opts = [
            option_map[opt_id] for opt_id in item.selected_options if opt_id in option_map
        ]
        if not chosen_opts:
            continue

        concrete_opts = [opt for opt in chosen_opts if not opt.is_escape_option]
        escape_opts = [opt for opt in chosen_opts if opt.is_escape_option]

        if concrete_opts:
            emitted_concrete_tags: set[str] = set()
            for opt in concrete_opts:
                emitted_concrete_tags.update(opt.signal_tags)
            active_branch_tags.update(emitted_concrete_tags)

            for followup_key in template.followup_question_keys:
                followup_tmpl = bank_lookup.get(followup_key)
                if followup_tmpl is not None and (
                    not followup_tmpl.branch_trigger_tags
                    or (set(followup_tmpl.branch_trigger_tags) & emitted_concrete_tags)
                ):
                    unlocked_followups.add(followup_key)

            for esc_opt in escape_opts:
                secondary_exploration_tags.update(esc_opt.signal_tags)
        else:
            for esc_opt in escape_opts:
                escape_only_tags.update(esc_opt.signal_tags)
                if "signal:pivot_broaden" in esc_opt.signal_tags and item.question_key:
                    pivoted_keys.add(item.question_key)

    ordered_covered_dims = tuple(
        dim
        for dim in DISCOVERY_DIMENSIONS
        if dim in covered_dims_seen  # type: ignore[comparison-overlap]
    )

    return ExtractedTranscriptSignals(
        asked_question_keys=frozenset(asked_keys),
        covered_dimensions=ordered_covered_dims,  # type: ignore[arg-type]
        active_branch_tags=frozenset(active_branch_tags),
        unlocked_followup_keys=frozenset(unlocked_followups),
        escape_only_tags=frozenset(escape_only_tags),
        secondary_exploration_tags=frozenset(secondary_exploration_tags),
        pivoted_question_keys=frozenset(pivoted_keys),
    )


def _extract_context_phrases(context: StudentDiscoveryContext) -> tuple[tuple[str, ...], ...]:
    """Collect tokenized word sequences from student profile, attributes, and academics."""
    raw_texts: list[str] = []
    if context.self_description:
        raw_texts.append(context.self_description)
    if context.board_or_curriculum:
        raw_texts.append(context.board_or_curriculum)
    for attr in context.attributes:
        raw_texts.append(attr.label)
        if attr.notes:
            raw_texts.append(attr.notes)
    raw_texts.extend(context.academic_streams)
    raw_texts.extend(context.academic_subjects)

    tokenized = [tokens for text in raw_texts if (tokens := _tokenize_phrase(text))]
    return tuple(tokenized)


def _phrase_matches_tag(
    phrase_tokens: tuple[str, ...],
    phrase_token_set: frozenset[str],
    tag_tokens: tuple[str, ...],
) -> bool:
    """Match single-word or multi-word tag tokens on word boundaries (avoiding partial hits)."""
    if not tag_tokens:
        return False
    if len(tag_tokens) == 1:
        target = tag_tokens[0]
        if target in phrase_token_set:
            return True
        if len(target) >= 3:
            if f"{target}s" in phrase_token_set:
                return True
            if target.endswith("s") and len(target) >= 4 and target[:-1] in phrase_token_set:
                return True
        return False

    window = len(tag_tokens)
    if len(phrase_tokens) < window:
        return False
    return any(
        phrase_tokens[idx : idx + window] == tag_tokens
        for idx in range(len(phrase_tokens) - window + 1)
    )


def match_profile_context_tags(
    template: QuestionTemplate,
    context: StudentDiscoveryContext,
) -> tuple[str, ...]:
    """Return all subject_interest_tags on template matched by the student's context."""
    if not template.subject_interest_tags:
        return ()

    phrases = _extract_context_phrases(context)
    if not phrases:
        return ()

    all_tokens_flat = frozenset(tok for phrase in phrases for tok in phrase)
    matched: list[str] = []

    for raw_tag in template.subject_interest_tags:
        tag_tokens = _tokenize_phrase(raw_tag)
        if not tag_tokens:
            continue
        if len(tag_tokens) == 1:
            if _phrase_matches_tag((), all_tokens_flat, tag_tokens):
                matched.append(raw_tag)
        elif any(_phrase_matches_tag(phrase, all_tokens_flat, tag_tokens) for phrase in phrases):
            matched.append(raw_tag)

    return tuple(matched)


def rank_eligible_questions(
    *,
    context: StudentDiscoveryContext,
    transcript: Sequence[TranscriptQuestionSignal] = (),
    question_bank: Sequence[QuestionTemplate] = QUESTION_BANK,
) -> tuple[ScoredQuestionCandidate, ...]:
    """Score and deterministically rank all eligible next-question candidates.

    Scoring breakdown:
    - +40 points if template.dimension has not yet been covered by an answered question.
    - +30 points if template.branch_trigger_tags match active branch signals from prior answers.
    - +15 points if template.subject_interest_tags match student profile/attributes/academics.
    - + template.base_priority.
    """
    bank_by_key = {t.question_key: t for t in question_bank}
    signals = extract_transcript_signals(transcript, question_bank_by_key=bank_by_key)
    covered_set = set(signals.covered_dimensions)

    scored_with_index: list[tuple[int, ScoredQuestionCandidate]] = []

    for bank_idx, template in enumerate(question_bank):
        if template.question_key in signals.asked_question_keys:
            continue
        if not template.applies_to_level(context.education_level):
            continue

        matched_branch_tags = tuple(
            tag for tag in template.branch_trigger_tags if tag in signals.active_branch_tags
        )
        # Conditional follow-up questions are only eligible when unlocked by a matching
        # concrete branch signal, avoiding irrelevant or redundant follow-up prompts.
        if template.branch_trigger_tags and not matched_branch_tags:
            continue

        uncovered_bonus = UNCOVERED_DIMENSION_POINTS if template.dimension not in covered_set else 0
        branch_bonus = BRANCH_MATCH_POINTS if matched_branch_tags else 0

        matched_context = match_profile_context_tags(template, context)
        profile_bonus = PROFILE_CONTEXT_POINTS if matched_context else 0

        total_score = template.base_priority + uncovered_bonus + branch_bonus + profile_bonus

        scored_with_index.append(
            (
                bank_idx,
                ScoredQuestionCandidate(
                    template=template,
                    total_score=total_score,
                    base_priority=template.base_priority,
                    uncovered_dimension_bonus=uncovered_bonus,
                    branch_match_bonus=branch_bonus,
                    profile_context_bonus=profile_bonus,
                    matched_branch_tags=matched_branch_tags,
                    matched_context_tags=matched_context,
                ),
            )
        )

    def _deterministic_sort_key(item: tuple[int, ScoredQuestionCandidate]) -> tuple[object, ...]:
        bank_idx, candidate = item
        return (
            -candidate.total_score,
            0 if candidate.uncovered_dimension_bonus > 0 else 1,
            0 if candidate.branch_match_bonus > 0 else 1,
            0 if candidate.profile_context_bonus > 0 else 1,
            -candidate.base_priority,
            _DIMENSION_ORDER.get(candidate.template.dimension, 999),
            bank_idx,
            candidate.template.question_key,
        )

    scored_with_index.sort(key=_deterministic_sort_key)
    return tuple(candidate for _, candidate in scored_with_index)


def select_next_question(
    *,
    context: StudentDiscoveryContext,
    transcript: Sequence[TranscriptQuestionSignal] = (),
    max_questions: int = 10,
    question_bank: Sequence[QuestionTemplate] = QUESTION_BANK,
) -> ScoredQuestionCandidate | None:
    """Select the single highest-scoring next question, or None if no question should be generated.

    Enforces:
    - Never generates a question if an unanswered question already exists in transcript.
    - Never exceeds max_questions.
    - Returns None when no eligible unasked question templates remain.
    """
    if len(transcript) >= max_questions:
        return None
    if any(not item.is_answered for item in transcript):
        return None

    ranked = rank_eligible_questions(
        context=context,
        transcript=transcript,
        question_bank=question_bank,
    )
    return ranked[0] if ranked else None


def compute_discovery_progress(
    *,
    status: DiscoverySessionStatus,
    max_questions: int,
    transcript: Sequence[TranscriptQuestionSignal],
    min_questions: int = MIN_DISCOVERY_QUESTIONS,
) -> DiscoveryProgressResponse:
    """Compute consistent progress and completion eligibility for a discovery session."""
    signals = extract_transcript_signals(transcript)
    generated_count = len(transcript)
    answered_count = sum(1 for item in transcript if item.is_answered)
    is_complete = status == "completed"
    can_complete_early = status == "in_progress" and answered_count >= min_questions

    return DiscoveryProgressResponse(
        answered_count=answered_count,
        generated_count=generated_count,
        min_questions=min_questions,
        max_questions=max_questions,
        dimensions_covered=list(signals.covered_dimensions),
        total_dimensions=len(DISCOVERY_DIMENSIONS),
        can_complete_early=can_complete_early,
        is_complete=is_complete,
    )


__all__ = [
    "BRANCH_MATCH_POINTS",
    "PROFILE_CONTEXT_POINTS",
    "UNCOVERED_DIMENSION_POINTS",
    "ExtractedTranscriptSignals",
    "ScoredQuestionCandidate",
    "StudentAttributeSignal",
    "StudentDiscoveryContext",
    "TranscriptQuestionSignal",
    "build_student_discovery_context",
    "build_transcript_signals_from_questions",
    "compute_discovery_progress",
    "extract_transcript_signals",
    "match_profile_context_tags",
    "rank_eligible_questions",
    "select_next_question",
]
