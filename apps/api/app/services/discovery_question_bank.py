"""Versioned, curated question bank for the CareerLens Adaptive Question Engine.

Guardrails:
- Explores student curiosity, work/learning preferences, values, and pathway openness.
- Strictly avoids aptitude puzzles, right/wrong grading, personality/clinical labels,
  or implying that academic marks determine a student's career potential.
- Every choice question includes low-pressure escape options (such as 'not_sure',
  'other', or 'explore_something_else') so students are never forced into an artificial fit.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from app.schemas.discovery import (
    DISCOVERY_DIMENSIONS,
    DiscoveryDimension,
    DiscoveryQuestionOption,
    DiscoveryQuestionType,
)
from app.schemas.profile import EducationLevel

QUESTION_BANK_VERSION = "1.0.0"

EducationApplicability = Literal["10th", "12th", "both"]


@dataclass(frozen=True, slots=True)
class QuestionOptionTemplate:
    """Immutable choice option template with branching signal metadata."""

    id: str
    label: str
    description: str | None = None
    signal_tags: tuple[str, ...] = ()
    is_escape_option: bool = False

    def to_schema(self) -> DiscoveryQuestionOption:
        return DiscoveryQuestionOption(
            id=self.id,
            label=self.label,
            description=self.description,
        )


@dataclass(frozen=True, slots=True)
class QuestionTemplate:
    """Immutable, versioned discovery question template."""

    question_key: str
    dimension: DiscoveryDimension
    education_applicability: EducationApplicability
    prompt_text: str
    question_type: DiscoveryQuestionType
    options: tuple[QuestionOptionTemplate, ...] = ()
    min_select: int = 1
    max_select: int | None = None
    branch_trigger_tags: tuple[str, ...] = ()
    subject_interest_tags: tuple[str, ...] = ()
    base_priority: int = 50
    followup_question_keys: tuple[str, ...] = ()
    followup_note: str | None = None

    @property
    def applicable_levels(self) -> tuple[EducationLevel, ...]:
        if self.education_applicability == "both":
            return ("10th", "12th")
        return (self.education_applicability,)

    def applies_to_level(self, level: EducationLevel) -> bool:
        return level in self.applicable_levels

    @property
    def option_ids(self) -> tuple[str, ...]:
        return tuple(opt.id for opt in self.options)

    def to_public_options(self) -> list[DiscoveryQuestionOption] | None:
        if self.question_type == "open_text":
            return None
        return [opt.to_schema() for opt in self.options]


# Reusable low-pressure escape options included across choice templates.
_OPT_NOT_SURE = QuestionOptionTemplate(
    id="not_sure",
    label="Not sure yet",
    description="I am still figuring this out and open to exploring",
    signal_tags=("signal:exploratory",),
    is_escape_option=True,
)
_OPT_OTHER = QuestionOptionTemplate(
    id="other",
    label="Other / a mix of different things",
    description="My preference combines a few areas or something not listed here",
    signal_tags=("signal:mixed_interests",),
    is_escape_option=True,
)
_OPT_EXPLORE_ELSE = QuestionOptionTemplate(
    id="explore_something_else",
    label="I want to explore something else",
    description="None of these feel right — show me broader possibilities",
    signal_tags=("signal:pivot_broaden",),
    is_escape_option=True,
)


QUESTION_BANK: tuple[QuestionTemplate, ...] = (
    # =========================================================================
    # Dimension 1: activity_interests (5 templates)
    # =========================================================================
    QuestionTemplate(
        question_key="act_free_project_domains",
        dimension="activity_interests",
        education_applicability="both",
        prompt_text=(
            "If you had a free week to try any hands-on project with zero grading or exam "
            "pressure, which one or two activities sound most interesting?"
        ),
        question_type="multi_choice",
        min_select=1,
        max_select=2,
        base_priority=95,
        followup_question_keys=(
            "act_tech_software_vs_hardware",
            "act_health_people_vs_lab",
            "act_creative_media_vs_product",
            "act_business_finance_vs_ventures",
        ),
        options=(
            QuestionOptionTemplate(
                id="build_apps_or_devices",
                label="Building an app, game, website, or smart electronic gadget",
                description="Coding, robotics, circuits, or digital tools",
                signal_tags=("domain:tech_engineering", "branch:tech"),
            ),
            QuestionOptionTemplate(
                id="investigate_nature_or_health",
                label="Exploring how the human body, living systems, or environment work",
                description="Healthcare, biology, sustainability, or lab experiments",
                signal_tags=("domain:health_bioscience", "branch:health_bio"),
            ),
            QuestionOptionTemplate(
                id="plan_business_or_money",
                label="Planning a small business idea, event budget, or market strategy",
                description="Entrepreneurship, finance, economics, or management",
                signal_tags=("domain:commerce_management", "branch:commerce"),
            ),
            QuestionOptionTemplate(
                id="design_visuals_or_stories",
                label="Designing visuals, product concepts, videos, or written stories",
                description="UI/UX, architecture, media, communication, or arts",
                signal_tags=("domain:design_communication", "branch:creative"),
            ),
            QuestionOptionTemplate(
                id="understand_people_or_society",
                label="Understanding community issues, law, psychology, or teaching others",
                description="Social impact, policy, counseling, or education",
                signal_tags=("domain:social_humanities", "branch:social"),
            ),
            _OPT_NOT_SURE,
            _OPT_EXPLORE_ELSE,
        ),
    ),
    QuestionTemplate(
        question_key="act_tech_software_vs_hardware",
        dimension="activity_interests",
        education_applicability="both",
        prompt_text=(
            "Within technology and engineering, which side feels more exciting to explore further?"
        ),
        question_type="single_choice",
        base_priority=82,
        branch_trigger_tags=("branch:tech", "domain:tech_engineering"),
        subject_interest_tags=(
            "computer",
            "python",
            "coding",
            "robotics",
            "physics",
            "electronics",
        ),
        followup_note="Disambiguates software/AI vs physical engineering/hardware.",
        options=(
            QuestionOptionTemplate(
                id="software_and_ai",
                label="Software, websites, and AI tools",
                description="Writing code, building apps, and solving logic problems on a computer",
                signal_tags=("track:software_cs", "style:digital_building"),
            ),
            QuestionOptionTemplate(
                id="data_and_patterns",
                label="Data, patterns, and smart decision-making",
                description="Finding insights in numbers, charts, predictions, and analytics",
                signal_tags=("track:data_analytics", "style:analytical"),
            ),
            QuestionOptionTemplate(
                id="machines_and_electronics",
                label="Physical machines, electronics, robotics, or infrastructure",
                description="Sensors, hardware prototypes, vehicles, energy, or structures",
                signal_tags=("track:core_engineering", "style:hands_on"),
            ),
            _OPT_OTHER,
            _OPT_EXPLORE_ELSE,
        ),
    ),
    QuestionTemplate(
        question_key="act_health_people_vs_lab",
        dimension="activity_interests",
        education_applicability="both",
        prompt_text=(
            "When you think about biology, health, or environmental topics, what kind of role "
            "appeals to you more?"
        ),
        question_type="single_choice",
        base_priority=80,
        branch_trigger_tags=("branch:health_bio", "domain:health_bioscience"),
        subject_interest_tags=(
            "biology",
            "health",
            "medicine",
            "chemistry",
            "environment",
            "biotech",
        ),
        options=(
            QuestionOptionTemplate(
                id="direct_patient_care",
                label="Working directly with people to improve their health and wellbeing",
                description="Clinical care, therapy, nutrition, nursing, or medicine",
                signal_tags=("track:clinical_health", "style:people_facing"),
            ),
            QuestionOptionTemplate(
                id="biotech_and_lab_research",
                label="Discovering solutions in a lab — biotech, genetics, or pharmaceuticals",
                description="Scientific research, diagnostics, and life-science innovation",
                signal_tags=("track:biotech_research", "style:lab_research"),
            ),
            QuestionOptionTemplate(
                id="environment_and_sustainability",
                label="Protecting ecosystems, agriculture, food science, or climate resilience",
                description="Fieldwork, sustainability, and environmental science",
                signal_tags=("track:environmental_science", "style:field_applied"),
            ),
            _OPT_NOT_SURE,
            _OPT_EXPLORE_ELSE,
        ),
    ),
    QuestionTemplate(
        question_key="act_creative_media_vs_product",
        dimension="activity_interests",
        education_applicability="both",
        prompt_text=(
            "In creative and communication fields, what kind of work would you enjoy creating most?"
        ),
        question_type="single_choice",
        base_priority=80,
        branch_trigger_tags=("branch:creative", "domain:design_communication"),
        subject_interest_tags=("design", "art", "drawing", "writing", "media", "video", "english"),
        options=(
            QuestionOptionTemplate(
                id="digital_product_ux",
                label="Designing digital interfaces, products, or physical spaces",
                description="UI/UX design, industrial design, or architecture",
                signal_tags=("track:product_architecture_design", "style:structured_creative"),
            ),
            QuestionOptionTemplate(
                id="visual_media_animation",
                label="Visual storytelling, film, animation, photography, or game art",
                description="Bringing ideas to life through visuals, sound, and motion",
                signal_tags=("track:media_production", "style:expressive_creative"),
            ),
            QuestionOptionTemplate(
                id="writing_journalism_strategy",
                label="Writing, journalism, content strategy, or public communication",
                description="Explaining ideas, researching stories, and connecting with audiences",
                signal_tags=("track:media_journalism", "style:verbal_analytical"),
            ),
            _OPT_OTHER,
            _OPT_EXPLORE_ELSE,
        ),
    ),
    QuestionTemplate(
        question_key="act_business_finance_vs_ventures",
        dimension="activity_interests",
        education_applicability="both",
        prompt_text=(
            "Within business, commerce, and social leadership, which direction sounds most "
            "interesting?"
        ),
        question_type="single_choice",
        base_priority=80,
        branch_trigger_tags=(
            "branch:commerce",
            "branch:social",
            "domain:commerce_management",
            "domain:social_humanities",
        ),
        subject_interest_tags=(
            "commerce",
            "economics",
            "accountancy",
            "business",
            "finance",
            "law",
            "history",
        ),
        options=(
            QuestionOptionTemplate(
                id="finance_and_economics",
                label="Finance, accounting, markets, and economic analysis",
                description="Understanding how money, investments, and businesses operate",
                signal_tags=("track:finance_accounting", "style:quantitative"),
            ),
            QuestionOptionTemplate(
                id="entrepreneurship_and_marketing",
                label="Building products/brands, marketing, and leading teams",
                description="Launching ideas, understanding customers, and organizing projects",
                signal_tags=("track:business_management", "style:collaborative_leadership"),
            ),
            QuestionOptionTemplate(
                id="law_policy_and_psychology",
                label="Law, public policy, psychology, or social development",
                description="Advocacy, human behavior, governance, and community impact",
                signal_tags=("track:law_psychology_policy", "style:people_analytical"),
            ),
            _OPT_NOT_SURE,
            _OPT_EXPLORE_ELSE,
        ),
    ),
    # =========================================================================
    # Dimension 2: subject_affinity (5 templates)
    # =========================================================================
    QuestionTemplate(
        question_key="sub_curiosity_beyond_marks",
        dimension="subject_affinity",
        education_applicability="both",
        prompt_text=(
            "Setting exam marks completely aside, which types of school topics naturally make "
            "you curious to ask 'why' or learn more?"
        ),
        question_type="multi_choice",
        min_select=1,
        max_select=2,
        base_priority=90,
        options=(
            QuestionOptionTemplate(
                id="math_and_logical_systems",
                label="Mathematics, logic, computing, or step-by-step problem solving",
                signal_tags=("affinity:quantitative_logic", "domain:tech_engineering"),
            ),
            QuestionOptionTemplate(
                id="physics_and_how_things_work",
                label="Physics, mechanics, energy, and how physical systems work",
                signal_tags=("affinity:physical_sciences", "domain:tech_engineering"),
            ),
            QuestionOptionTemplate(
                id="biology_chemistry_life",
                label="Biology, chemistry, health, or everyday natural phenomena",
                signal_tags=("affinity:life_chemical_sciences", "domain:health_bioscience"),
            ),
            QuestionOptionTemplate(
                id="economics_trade_society",
                label="Economics, business, history, civics, or current events",
                signal_tags=(
                    "affinity:commerce_social",
                    "domain:commerce_management",
                    "domain:social_humanities",
                ),
            ),
            QuestionOptionTemplate(
                id="languages_art_design",
                label="Languages, literature, design, music, or visual arts",
                signal_tags=("affinity:creative_humanities", "domain:design_communication"),
            ),
            _OPT_NOT_SURE,
            _OPT_OTHER,
        ),
    ),
    QuestionTemplate(
        question_key="sub_10th_new_topic_curiosity",
        dimension="subject_affinity",
        education_applicability="10th",
        prompt_text=(
            "As you look ahead after Class 10, are there newer subjects you haven't studied "
            "deeply yet that you would like to try?"
        ),
        question_type="multi_choice",
        min_select=1,
        max_select=2,
        base_priority=78,
        options=(
            QuestionOptionTemplate(
                id="try_programming_electronics",
                label="Computer programming, AI basics, or electronics",
                signal_tags=("explore:cs_electronics", "domain:tech_engineering"),
            ),
            QuestionOptionTemplate(
                id="try_business_economics",
                label="Business studies, accountancy, or personal finance",
                signal_tags=("explore:commerce", "domain:commerce_management"),
            ),
            QuestionOptionTemplate(
                id="try_psychology_media_law",
                label="Psychology, media studies, design, or legal basics",
                signal_tags=(
                    "explore:humanities_design",
                    "domain:social_humanities",
                    "domain:design_communication",
                ),
            ),
            QuestionOptionTemplate(
                id="deepen_core_sciences",
                label="Deeper physics, chemistry, mathematics, or biology",
                signal_tags=(
                    "explore:core_science",
                    "domain:health_bioscience",
                    "domain:tech_engineering",
                ),
            ),
            _OPT_NOT_SURE,
            _OPT_EXPLORE_ELSE,
        ),
    ),
    QuestionTemplate(
        question_key="sub_12th_interdisciplinary_mix",
        dimension="subject_affinity",
        education_applicability="12th",
        prompt_text=(
            "In college, would you prefer focusing deeply on one core subject or combining two "
            "different fields together?"
        ),
        question_type="single_choice",
        base_priority=78,
        options=(
            QuestionOptionTemplate(
                id="single_core_depth",
                label="Go deep into one specialized technical, scientific, or professional field",
                signal_tags=("depth:specialized",),
            ),
            QuestionOptionTemplate(
                id="tech_plus_domain",
                label=(
                    "Combine computing/data with another field (like business, biology, or design)"
                ),
                signal_tags=("depth:interdisciplinary", "domain:tech_engineering"),
            ),
            QuestionOptionTemplate(
                id="people_plus_strategy",
                label=(
                    "Combine communication, management, or social sciences with practical projects"
                ),
                signal_tags=(
                    "depth:interdisciplinary",
                    "domain:commerce_management",
                    "domain:social_humanities",
                ),
            ),
            _OPT_NOT_SURE,
            _OPT_OTHER,
        ),
    ),
    QuestionTemplate(
        question_key="sub_draining_tasks_to_avoid",
        dimension="subject_affinity",
        education_applicability="both",
        prompt_text=(
            "Which type of day-to-day study activity feels most draining if a course revolved "
            "mostly around it?"
        ),
        question_type="single_choice",
        base_priority=72,
        subject_interest_tags=(
            "memorization",
            "essays",
            "equations",
            "theory",
            "textbook",
            "writing",
        ),
        options=(
            QuestionOptionTemplate(
                id="avoid_heavy_memorization",
                label="Memorizing large volumes of facts and long textbook chapters",
                signal_tags=("avoid:rote_memorization", "style:problem_solving"),
            ),
            QuestionOptionTemplate(
                id="avoid_abstract_equations",
                label="Working through long pages of abstract equations all day",
                signal_tags=("avoid:heavy_abstract_math", "style:applied_contextual"),
            ),
            QuestionOptionTemplate(
                id="avoid_open_ended_essays",
                label="Writing long open-ended essays or subjective critiques",
                signal_tags=("avoid:long_form_writing", "style:structured_tasks"),
            ),
            QuestionOptionTemplate(
                id="comfortable_with_most",
                label="None of these bother me much if the topic is meaningful",
                signal_tags=("signal:flexible_learner",),
            ),
            _OPT_NOT_SURE,
        ),
    ),
    QuestionTemplate(
        question_key="sub_math_comfort_preference",
        dimension="subject_affinity",
        education_applicability="both",
        prompt_text=(
            "How much mathematics or quantitative work would you enjoy having in your future "
            "studies?"
        ),
        question_type="single_choice",
        base_priority=74,
        subject_interest_tags=("mathematics", "math", "statistics", "accountancy", "physics"),
        options=(
            QuestionOptionTemplate(
                id="math_central",
                label="A lot — I enjoy math, logic, or quantitative modeling as a core tool",
                signal_tags=("quant:high",),
            ),
            QuestionOptionTemplate(
                id="math_applied_moderate",
                label="Some practical math, data, or budgeting is fine, just not pure theory",
                signal_tags=("quant:moderate",),
            ),
            QuestionOptionTemplate(
                id="math_minimal",
                label="Minimal math — I prefer visual, verbal, biological, or people-focused work",
                signal_tags=("quant:low",),
            ),
            _OPT_NOT_SURE,
        ),
    ),
    # =========================================================================
    # Dimension 3: learning_and_work_style (5 templates)
    # =========================================================================
    QuestionTemplate(
        question_key="sty_learning_mode_hands_on_vs_concepts",
        dimension="learning_and_work_style",
        education_applicability="both",
        prompt_text=(
            "When you learn something new, which format helps everything click best for you?"
        ),
        question_type="single_choice",
        base_priority=88,
        subject_interest_tags=(
            "practical",
            "hands-on",
            "workshop",
            "experiments",
            "laboratory",
            "prototype",
            "projects",
        ),
        options=(
            QuestionOptionTemplate(
                id="learn_by_building",
                label="Trying it hands-on — labs, workshops, coding, or making a prototype",
                signal_tags=("style:hands_on", "format:practical"),
            ),
            QuestionOptionTemplate(
                id="learn_by_concepts",
                label=(
                    "Understanding the core theory and reading/watching structured "
                    "explanations first"
                ),
                signal_tags=("style:conceptual", "format:academic"),
            ),
            QuestionOptionTemplate(
                id="learn_by_case_studies",
                label="Discussing real-world case studies, stories, and examples with others",
                signal_tags=("style:case_based", "format:interactive"),
            ),
            _OPT_OTHER,
            _OPT_NOT_SURE,
        ),
    ),
    QuestionTemplate(
        question_key="sty_team_vs_independent_energy",
        dimension="learning_and_work_style",
        education_applicability="both",
        prompt_text=("On a typical project, how do you most enjoy working?"),
        question_type="single_choice",
        base_priority=76,
        subject_interest_tags=(
            "teamwork",
            "leadership",
            "public speaking",
            "debate",
            "independent",
            "collaboration",
        ),
        options=(
            QuestionOptionTemplate(
                id="independent_deep_focus",
                label="Mostly independently where I can focus deeply on my own part",
                signal_tags=("social_mode:independent",),
            ),
            QuestionOptionTemplate(
                id="small_collaborative_team",
                label="In a small team where everyone bounces ideas and builds together",
                signal_tags=("social_mode:collaborative",),
            ),
            QuestionOptionTemplate(
                id="leading_or_helping_people",
                label="Coordinating groups, presenting, or directly helping/guiding people",
                signal_tags=("social_mode:people_leading",),
            ),
            _OPT_OTHER,
            _OPT_NOT_SURE,
        ),
    ),
    QuestionTemplate(
        question_key="sty_problem_structure_preference",
        dimension="learning_and_work_style",
        education_applicability="both",
        prompt_text=("What kind of challenges feel most satisfying to solve?"),
        question_type="single_choice",
        base_priority=73,
        options=(
            QuestionOptionTemplate(
                id="clear_rules_precision",
                label="Clear problems where precision, accuracy, and reliable systems matter",
                signal_tags=("structure:high_precision",),
            ),
            QuestionOptionTemplate(
                id="open_ended_invention",
                label="Open-ended briefs where there are many ways to invent or design an answer",
                signal_tags=("structure:open_creative",),
            ),
            QuestionOptionTemplate(
                id="human_situations",
                label="Real human situations that require empathy, judgment, and communication",
                signal_tags=("structure:human_centered",),
            ),
            _OPT_NOT_SURE,
            _OPT_EXPLORE_ELSE,
        ),
    ),
    QuestionTemplate(
        question_key="sty_work_environment_setting",
        dimension="learning_and_work_style",
        education_applicability="both",
        prompt_text=(
            "Imagining your future day-to-day environment, which settings sound appealing? "
            "(Pick up to 2)"
        ),
        question_type="multi_choice",
        min_select=1,
        max_select=2,
        base_priority=70,
        options=(
            QuestionOptionTemplate(
                id="env_tech_studio_office",
                label="A modern tech workspace, design studio, or remote digital setup",
                signal_tags=("env:digital_studio",),
            ),
            QuestionOptionTemplate(
                id="env_lab_clinic_research",
                label="A research laboratory, hospital, or clinical healthcare setting",
                signal_tags=("env:lab_clinical",),
            ),
            QuestionOptionTemplate(
                id="env_field_workshop_site",
                label="Engineering workshops, outdoor sites, manufacturing, or fieldwork",
                signal_tags=("env:field_workshop",),
            ),
            QuestionOptionTemplate(
                id="env_community_court_classroom",
                label="Organizations, courtrooms, media rooms, classrooms, or community spaces",
                signal_tags=("env:public_institutional",),
            ),
            _OPT_NOT_SURE,
            _OPT_OTHER,
        ),
    ),
    QuestionTemplate(
        question_key="sty_12th_assessment_comfort",
        dimension="learning_and_work_style",
        education_applicability="12th",
        prompt_text=(
            "In undergraduate studies, which style of coursework evaluation suits you better?"
        ),
        question_type="single_choice",
        base_priority=68,
        options=(
            QuestionOptionTemplate(
                id="eval_projects_portfolios",
                label="Continuous lab work, coding assignments, studios, and project portfolios",
                signal_tags=("eval:portfolio_practical",),
            ),
            QuestionOptionTemplate(
                id="eval_structured_exams",
                label="Clear syllabi, structured exams, and professional certification milestones",
                signal_tags=("eval:structured_professional",),
            ),
            QuestionOptionTemplate(
                id="eval_balanced_mix",
                label="A balanced mix of classroom exams and hands-on internships",
                signal_tags=("eval:balanced",),
            ),
            _OPT_NOT_SURE,
        ),
    ),
    # =========================================================================
    # Dimension 4: career_values_and_motivators (4 templates)
    # =========================================================================
    QuestionTemplate(
        question_key="val_core_career_motivators",
        dimension="career_values_and_motivators",
        education_applicability="both",
        prompt_text=(
            "What matters most to you when you picture a fulfilling career in the future? "
            "(Choose 1 or 2)"
        ),
        question_type="multi_choice",
        min_select=1,
        max_select=2,
        base_priority=86,
        options=(
            QuestionOptionTemplate(
                id="val_create_innovate",
                label="Creating new technology, designs, or original work",
                signal_tags=("value:innovation_creativity",),
            ),
            QuestionOptionTemplate(
                id="val_help_people_society",
                label="Making a visible, positive difference in people's lives or society",
                signal_tags=("value:social_health_impact",),
            ),
            QuestionOptionTemplate(
                id="val_stability_growth",
                label="Clear career stability, strong demand, and steady financial independence",
                signal_tags=("value:stability_security",),
            ),
            QuestionOptionTemplate(
                id="val_autonomy_entrepreneurship",
                label="Independence to start my own venture, freelance, or lead initiatives",
                signal_tags=("value:entrepreneurship_autonomy",),
            ),
            QuestionOptionTemplate(
                id="val_deep_expertise",
                label="Becoming a respected specialist or researcher in a fascinating subject",
                signal_tags=("value:mastery_research",),
            ),
            _OPT_NOT_SURE,
            _OPT_OTHER,
        ),
    ),
    QuestionTemplate(
        question_key="val_impact_audience",
        dimension="career_values_and_motivators",
        education_applicability="both",
        prompt_text=("Whose problems would you feel proudest helping solve?"),
        question_type="single_choice",
        base_priority=74,
        options=(
            QuestionOptionTemplate(
                id="impact_everyday_users",
                label="Everyday users through helpful products, apps, or well-designed tools",
                signal_tags=("audience:consumers_products",),
            ),
            QuestionOptionTemplate(
                id="impact_patients_communities",
                label="Patients, students, families, or underserved communities",
                signal_tags=("audience:healthcare_community",),
            ),
            QuestionOptionTemplate(
                id="impact_organizations_economy",
                label="Businesses, startups, financial systems, or public institutions",
                signal_tags=("audience:organizations_markets",),
            ),
            QuestionOptionTemplate(
                id="impact_planet_science",
                label="Scientific knowledge, clean energy, climate, or future infrastructure",
                signal_tags=("audience:science_sustainability",),
            ),
            _OPT_NOT_SURE,
            _OPT_EXPLORE_ELSE,
        ),
    ),
    QuestionTemplate(
        question_key="val_12th_time_horizon",
        dimension="career_values_and_motivators",
        education_applicability="12th",
        prompt_text=(
            "How do you feel about the length of study after Class 12 before starting full-time "
            "work?"
        ),
        question_type="single_choice",
        base_priority=75,
        subject_interest_tags=(
            "medicine",
            "mbbs",
            "law",
            "research",
            "chartered accountancy",
            "phd",
        ),
        options=(
            QuestionOptionTemplate(
                id="horizon_3_to_4_yr_job_ready",
                label="I prefer a 3–4 year degree that leads directly into industry roles",
                signal_tags=("horizon:direct_undergrad",),
            ),
            QuestionOptionTemplate(
                id="horizon_open_to_longer_specialization",
                label=(
                    "I am comfortable with 5+ years or postgraduate specialization "
                    "(medicine, law, research, CA)"
                ),
                signal_tags=("horizon:long_professional",),
            ),
            QuestionOptionTemplate(
                id="horizon_skill_first_flexible",
                label=(
                    "I want practical internships and employable skills early, "
                    "keeping higher study optional"
                ),
                signal_tags=("horizon:flexible_applied",),
            ),
            _OPT_NOT_SURE,
        ),
    ),
    QuestionTemplate(
        question_key="val_10th_exploration_vs_focus",
        dimension="career_values_and_motivators",
        education_applicability="10th",
        prompt_text=(
            "Right now after Class 10, what is your biggest priority for the next two years?"
        ),
        question_type="single_choice",
        base_priority=77,
        subject_interest_tags=(
            "diploma",
            "vocational",
            "polytechnic",
            "undecided",
            "exploring",
        ),
        options=(
            QuestionOptionTemplate(
                id="keep_doors_open",
                label="Keeping multiple career doors open while I discover my strengths",
                signal_tags=("goal_10th:broad_flexibility",),
            ),
            QuestionOptionTemplate(
                id="start_practical_skills_early",
                label="Starting practical, job-relevant technical or vocational skills right away",
                signal_tags=("goal_10th:early_practical_diploma",),
            ),
            QuestionOptionTemplate(
                id="focus_on_clear_passion",
                label=(
                    "Focusing early on a specific area I already enjoy "
                    "(science, commerce, arts, or design)"
                ),
                signal_tags=("goal_10th:targeted_stream",),
            ),
            _OPT_NOT_SURE,
        ),
    ),
    # =========================================================================
    # Dimension 5: pathway_preferences (5 templates)
    # =========================================================================
    QuestionTemplate(
        question_key="pth_10th_stream_or_diploma_openness",
        dimension="pathway_preferences",
        education_applicability="10th",
        prompt_text=(
            "Which pathways after Class 10 are you currently open to considering? "
            "(Choose any that apply, up to 3)"
        ),
        question_type="multi_choice",
        min_select=1,
        max_select=3,
        base_priority=92,
        options=(
            QuestionOptionTemplate(
                id="path_science_pcm",
                label="Science with Mathematics (PCM / Computer Science)",
                signal_tags=("pathway_10th:science_pcm", "domain:tech_engineering"),
            ),
            QuestionOptionTemplate(
                id="path_science_pcb",
                label="Science with Biology (PCB / PCMB / Life Sciences)",
                signal_tags=("pathway_10th:science_pcb", "domain:health_bioscience"),
            ),
            QuestionOptionTemplate(
                id="path_commerce",
                label="Commerce (Business, Economics, Accountancy, with or without Math)",
                signal_tags=("pathway_10th:commerce", "domain:commerce_management"),
            ),
            QuestionOptionTemplate(
                id="path_arts_humanities",
                label="Arts / Humanities (Psychology, Design, Media, Social Sciences, Languages)",
                signal_tags=(
                    "pathway_10th:humanities",
                    "domain:social_humanities",
                    "domain:design_communication",
                ),
            ),
            QuestionOptionTemplate(
                id="path_polytechnic_vocational",
                label="Polytechnic Engineering Diploma or Applied Vocational Program",
                signal_tags=("pathway_10th:diploma_vocational", "style:hands_on"),
            ),
            _OPT_NOT_SURE,
            _OPT_EXPLORE_ELSE,
        ),
    ),
    QuestionTemplate(
        question_key="pth_10th_science_branch_preference",
        dimension="pathway_preferences",
        education_applicability="10th",
        prompt_text=(
            "If you are considering Science after Class 10, which combination feels most "
            "comfortable?"
        ),
        question_type="single_choice",
        base_priority=79,
        branch_trigger_tags=(
            "pathway_10th:science_pcm",
            "pathway_10th:science_pcb",
            "explore:core_science",
        ),
        options=(
            QuestionOptionTemplate(
                id="pcm_with_cs",
                label="Physics, Chemistry & Math (with Computer Science or Electronics)",
                signal_tags=("pathway_10th:pcm_cs",),
            ),
            QuestionOptionTemplate(
                id="pcb_health_life",
                label="Physics, Chemistry & Biology (focused on health, biotech, or life sciences)",
                signal_tags=("pathway_10th:pcb_only",),
            ),
            QuestionOptionTemplate(
                id="pcmb_both",
                label=(
                    "Both Math and Biology (PCMB) to keep engineering and life-science options open"
                ),
                signal_tags=("pathway_10th:pcmb",),
            ),
            _OPT_NOT_SURE,
            _OPT_EXPLORE_ELSE,
        ),
    ),
    QuestionTemplate(
        question_key="pth_12th_undergrad_format_openness",
        dimension="pathway_preferences",
        education_applicability="12th",
        prompt_text=(
            "Which types of undergraduate programs after Class 12 are you interested in "
            "exploring? (Choose up to 3)"
        ),
        question_type="multi_choice",
        min_select=1,
        max_select=3,
        base_priority=92,
        options=(
            QuestionOptionTemplate(
                id="ug_engineering_computing",
                label="Engineering & Computing (B.Tech / B.E. / BCA / B.Sc CS & Data Science)",
                signal_tags=("pathway_12th:engineering_cs", "domain:tech_engineering"),
            ),
            QuestionOptionTemplate(
                id="ug_medical_allied_bioscience",
                label="Healthcare, Allied Health, Pharmacy, Biotech, or Pure Sciences (B.Sc)",
                signal_tags=("pathway_12th:health_sciences", "domain:health_bioscience"),
            ),
            QuestionOptionTemplate(
                id="ug_business_finance_commerce",
                label=(
                    "Business, Management, Commerce, Economics, or Professional Finance "
                    "(BBA / B.Com / CA)"
                ),
                signal_tags=("pathway_12th:business_commerce", "domain:commerce_management"),
            ),
            QuestionOptionTemplate(
                id="ug_design_media_architecture",
                label=(
                    "Design, Architecture, Media, Animation, or Communication "
                    "(B.Des / B.Arch / BA Media)"
                ),
                signal_tags=("pathway_12th:design_media", "domain:design_communication"),
            ),
            QuestionOptionTemplate(
                id="ug_law_liberal_social",
                label="Law, Psychology, Liberal Arts, Public Policy, or Education (BA LLB / BA)",
                signal_tags=("pathway_12th:law_humanities", "domain:social_humanities"),
            ),
            _OPT_NOT_SURE,
            _OPT_EXPLORE_ELSE,
        ),
    ),
    QuestionTemplate(
        question_key="pth_12th_transition_or_cross_stream",
        dimension="pathway_preferences",
        education_applicability="12th",
        prompt_text=(
            "Are you looking mainly at degrees directly tied to your Class 12 subjects, or are "
            "you also open to cross-stream options?"
        ),
        question_type="single_choice",
        base_priority=76,
        subject_interest_tags=("commerce", "humanities", "arts", "pcm", "pcb", "science"),
        options=(
            QuestionOptionTemplate(
                id="stay_in_current_stream",
                label="Mainly courses that build directly on my current Class 12 stream",
                signal_tags=("transition:direct_stream",),
            ),
            QuestionOptionTemplate(
                id="open_to_cross_stream",
                label=(
                    "Very open to switching or exploring stream-neutral degrees "
                    "(design, management, law, BCA, media)"
                ),
                signal_tags=("transition:cross_stream_open",),
            ),
            QuestionOptionTemplate(
                id="compare_both_paths",
                label=(
                    "I would like to see both direct-stream choices and fresh alternatives "
                    "side by side"
                ),
                signal_tags=("transition:compare_both",),
            ),
            _OPT_NOT_SURE,
        ),
    ),
    QuestionTemplate(
        question_key="pth_practical_constraints_awareness",
        dimension="pathway_preferences",
        education_applicability="both",
        prompt_text=(
            "When evaluating courses, which practical factor is most helpful for us to keep in "
            "mind?"
        ),
        question_type="single_choice",
        base_priority=69,
        subject_interest_tags=(
            "employability",
            "internship",
            "entrance",
            "emerging",
            "diploma",
            "practical",
        ),
        options=(
            QuestionOptionTemplate(
                id="factor_broad_employability",
                label="Courses with strong hands-on skills and versatile job opportunities",
                signal_tags=("constraint:versatile_employability",),
            ),
            QuestionOptionTemplate(
                id="factor_moderate_exam_intensity",
                label=(
                    "Pathways that do not depend solely on a single ultra-competitive entrance exam"
                ),
                signal_tags=("constraint:multiple_entry_routes",),
            ),
            QuestionOptionTemplate(
                id="factor_emerging_fields",
                label="Modern, emerging specializations (AI, sustainability, UX, biotech, fintech)",
                signal_tags=("constraint:emerging_domains",),
            ),
            _OPT_OTHER,
            _OPT_NOT_SURE,
        ),
    ),
    # =========================================================================
    # Dimension 6: open_reflection (4 templates — open_text)
    # =========================================================================
    QuestionTemplate(
        question_key="ref_curiosity_or_dream_project",
        dimension="open_reflection",
        education_applicability="both",
        prompt_text=(
            "In a sentence or two, is there a topic, hobby, real-world problem, or kind of work "
            "you've always wanted to explore more — or anything important we should know about "
            "your preferences?"
        ),
        question_type="open_text",
        base_priority=84,
        followup_note="Primary open-text reflection prompt for personalizing explanations.",
    ),
    QuestionTemplate(
        question_key="ref_10th_questions_or_hesitations",
        dimension="open_reflection",
        education_applicability="10th",
        prompt_text=(
            "What feels most confusing or uncertain right now as you think about choosing a "
            "stream or diploma after Class 10?"
        ),
        question_type="open_text",
        base_priority=75,
    ),
    QuestionTemplate(
        question_key="ref_12th_ideal_college_experience",
        dimension="open_reflection",
        education_applicability="12th",
        prompt_text=(
            "Describe what an energizing first year after Class 12 looks like to you — what "
            "would you love to be building, studying, or experiencing?"
        ),
        question_type="open_text",
        base_priority=76,
    ),
    QuestionTemplate(
        question_key="ref_paths_to_rule_out",
        dimension="open_reflection",
        education_applicability="both",
        prompt_text=(
            "Are there any specific courses or career areas people often suggest to you that you "
            "already know you do NOT want to pursue? (Type 'none' if you are open to everything.)"
        ),
        question_type="open_text",
        base_priority=66,
    ),
)

_QUESTION_KEY_PATTERN = re.compile(r"^[a-z][a-z0-9_]{3,63}$")
_VALID_DIMENSIONS = frozenset(DISCOVERY_DIMENSIONS)
_VALID_APPLICABILITIES = frozenset({"10th", "12th", "both"})
_VALID_QUESTION_TYPES = frozenset({"single_choice", "multi_choice", "open_text"})


def validate_question_bank(
    templates: Sequence[QuestionTemplate],
) -> dict[str, QuestionTemplate]:
    """Validate question-bank integrity at import time and return a key-indexed lookup map.

    Detects duplicate or malformed question keys, invalid dimensions or applicability,
    malformed choice options or selection bounds, unresolved follow-up references, and
    invalid or unreachable branch_trigger_tags.
    """
    if not templates:
        raise ValueError("Question bank must contain at least one QuestionTemplate.")

    by_key: dict[str, QuestionTemplate] = {}
    emitted_tags_by_level: dict[EducationLevel, set[str]] = {"10th": set(), "12th": set()}

    for template in templates:
        key = template.question_key.strip() if isinstance(template.question_key, str) else ""
        if not key or key != template.question_key or not _QUESTION_KEY_PATTERN.fullmatch(key):
            raise ValueError(
                f"Invalid question_key {template.question_key!r}: must match "
                "^[a-z][a-z0-9_]{3,63}$ without leading/trailing whitespace."
            )
        if key in by_key:
            raise ValueError(f"Duplicate question_key detected in question bank: {key!r}.")
        if template.dimension not in _VALID_DIMENSIONS:
            raise ValueError(f"Template {key!r} has invalid dimension {template.dimension!r}.")
        if template.education_applicability not in _VALID_APPLICABILITIES:
            raise ValueError(
                f"Template {key!r} has invalid education_applicability "
                f"{template.education_applicability!r}."
            )
        if template.question_type not in _VALID_QUESTION_TYPES:
            raise ValueError(
                f"Template {key!r} has invalid question_type {template.question_type!r}."
            )
        if not isinstance(template.prompt_text, str) or not template.prompt_text.strip():
            raise ValueError(f"Template {key!r} must have a non-empty prompt_text.")
        if not (1 <= template.base_priority <= 100):
            raise ValueError(
                f"Template {key!r} base_priority ({template.base_priority}) must be in 1..100."
            )

        if template.question_type == "open_text":
            if template.options:
                raise ValueError(f"open_text template {key!r} must not define choice options.")
        else:
            if len(template.options) < 2:
                raise ValueError(f"Choice template {key!r} must define at least 2 options.")
            seen_opt_ids: set[str] = set()
            has_escape = False
            for opt in template.options:
                opt.to_schema()
                if opt.id in seen_opt_ids:
                    raise ValueError(
                        f"Choice template {key!r} contains duplicate option id {opt.id!r}."
                    )
                seen_opt_ids.add(opt.id)
                if opt.is_escape_option:
                    has_escape = True
                for raw_tag in opt.signal_tags:
                    if not isinstance(raw_tag, str) or not raw_tag.strip():
                        raise ValueError(
                            f"Option {opt.id!r} in template {key!r} has an empty signal_tag."
                        )
                    for level in template.applicable_levels:
                        emitted_tags_by_level[level].add(raw_tag)

            if not has_escape:
                raise ValueError(
                    f"Choice template {key!r} must include at least one escape option."
                )
            if template.question_type == "multi_choice":
                if (
                    template.min_select < 1
                    or template.max_select is None
                    or template.min_select > template.max_select
                    or template.max_select >= len(template.options)
                ):
                    raise ValueError(
                        f"multi_choice template {key!r} has invalid min_select/max_select bounds."
                    )

        by_key[key] = template

    # Second pass: cross-template follow-up reference and branch_trigger_tags reachability checks
    for key, template in by_key.items():
        template_levels = set(template.applicable_levels)
        for followup_key in template.followup_question_keys:
            if followup_key == key:
                raise ValueError(f"Template {key!r} cannot reference itself as a follow-up.")
            target = by_key.get(followup_key)
            if target is None:
                raise ValueError(
                    f"Template {key!r} references unknown follow-up question_key {followup_key!r}."
                )
            if not (template_levels & set(target.applicable_levels)):
                raise ValueError(
                    f"Follow-up {followup_key!r} on {key!r} has disjoint education applicability."
                )

        for trigger_tag in template.branch_trigger_tags:
            if not isinstance(trigger_tag, str) or not trigger_tag.strip():
                raise ValueError(f"Template {key!r} contains an empty branch_trigger_tag.")
            reachable = any(
                trigger_tag in emitted_tags_by_level[level] for level in template.applicable_levels
            )
            if not reachable:
                raise ValueError(
                    f"Template {key!r} declares unreachable branch_trigger_tag {trigger_tag!r}."
                )

    return by_key


QUESTION_BANK_BY_KEY: dict[str, QuestionTemplate] = validate_question_bank(QUESTION_BANK)


def get_question_template(question_key: str) -> QuestionTemplate | None:
    """Look up a versioned question template by its stable question_key."""
    return QUESTION_BANK_BY_KEY.get(question_key)


def get_templates_for_level(education_level: EducationLevel) -> tuple[QuestionTemplate, ...]:
    """Return all question templates applicable to the given student education level."""
    return tuple(t for t in QUESTION_BANK if t.applies_to_level(education_level))


def get_templates_by_dimension(
    dimension: DiscoveryDimension,
    *,
    education_level: EducationLevel | None = None,
) -> tuple[QuestionTemplate, ...]:
    """Return templates for a discovery dimension, optionally filtered by education level."""
    return tuple(
        t
        for t in QUESTION_BANK
        if t.dimension == dimension
        and (education_level is None or t.applies_to_level(education_level))
    )


__all__ = [
    "DISCOVERY_DIMENSIONS",
    "QUESTION_BANK",
    "QUESTION_BANK_BY_KEY",
    "QUESTION_BANK_VERSION",
    "EducationApplicability",
    "QuestionOptionTemplate",
    "QuestionTemplate",
    "get_question_template",
    "get_templates_by_dimension",
    "get_templates_for_level",
    "validate_question_bank",
]
