"""Central ORM model registry for Alembic metadata discovery."""

from app.db.base import Base
from app.db.models.academics import AcademicRecord, SubjectMark
from app.db.models.bookmarks import SavedCareer, SavedCourse
from app.db.models.catalog import Career, Course, CourseCareer, Specialization
from app.db.models.discovery import DiscoveryQuestion, DiscoverySession
from app.db.models.external import auth_users
from app.db.models.profile import StudentAttribute, StudentProfile
from app.db.models.recommendations import RecommendationItem, RecommendationRun

__all__ = [
    "AcademicRecord",
    "Base",
    "Career",
    "Course",
    "CourseCareer",
    "DiscoveryQuestion",
    "DiscoverySession",
    "RecommendationItem",
    "RecommendationRun",
    "SavedCareer",
    "SavedCourse",
    "Specialization",
    "StudentAttribute",
    "StudentProfile",
    "SubjectMark",
    "auth_users",
]
