"""Request / response validation (Pydantic v2)."""
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


# ---------- Requests ----------
class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=3, max_length=20, pattern=r"^[A-Za-z0-9_]+$",
                          description="3-20 letters, numbers or underscores")
    password: str = Field(min_length=6, max_length=64)

    @field_validator("username")
    @classmethod
    def strip_username(cls, v: str) -> str:
        return v.strip()


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=1, max_length=20)
    password: str = Field(min_length=1, max_length=64)


class ScoreSubmit(BaseModel):
    """A finished run. The server re-checks every number (see validate_run in main.py)."""
    model_config = ConfigDict(extra="forbid")
    score: int = Field(ge=0, le=5_000_000)
    distance: float = Field(ge=0, le=1_000_000)
    coins: int = Field(ge=0, le=100_000)
    obstacles_avoided: int = Field(ge=0, le=100_000)
    level: int = Field(ge=1, le=200)
    duration: float = Field(gt=0, le=3600, description="Seconds of active play")


# ---------- Responses ----------
class PlayerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    best_score: int
    games_played: int
    created_at: datetime


class PlayerProfile(PlayerOut):
    total_score: int
    total_distance: float
    total_coins: int
    total_playtime: float
    average_score: float
    rank: Optional[int] = None


class AuthResponse(BaseModel):
    token: str
    token_type: str = "bearer"
    player: PlayerOut


class ScoreOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    player_id: int
    score: int
    distance: float
    coins: int
    obstacles_avoided: int
    level: int
    duration: float
    created_at: datetime


class ScoreSubmitResponse(BaseModel):
    score: ScoreOut
    is_personal_best: bool
    personal_best: int
    rank: Optional[int] = None


class ScoreHistory(BaseModel):
    player_id: int
    total: int
    personal_best: int
    scores: List[ScoreOut]


class LeaderboardEntry(BaseModel):
    rank: int
    player_id: int
    username: str
    best_score: int
    games_played: int


class GlobalStats(BaseModel):
    total_players: int
    total_games: int
    top_score: int
    total_distance: float
    total_playtime: float
