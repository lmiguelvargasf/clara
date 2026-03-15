from msgspec import Struct


class CleaningAnalysis(Struct):
    room_type: str
    room_size: str
    dirt_severity: int
    clutter_multiplier: float
    identified_obstacles: list[str]


class CleaningEstimation(Struct):
    estimated_time_minutes: int
    special_equipment_needed: list[str]


class CleaningEstimateResponse(Struct):
    analysis: CleaningAnalysis
    analyses: list[CleaningAnalysis]
    estimation: CleaningEstimation
