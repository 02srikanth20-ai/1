"""Database models."""
from sqlalchemy import (BigInteger, Column, DateTime, Float, ForeignKey, Index,
                        Integer, String, func)
from sqlalchemy.orm import relationship

from database import Base


class Player(Base):
    __tablename__ = "players"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(20), nullable=False)                      # display name
    username_key = Column(String(20), nullable=False, unique=True, index=True)  # lower-case, unique
    password_hash = Column(String(128), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Aggregated statistics (updated whenever a score is accepted)
    best_score = Column(Integer, nullable=False, default=0, index=True)
    games_played = Column(Integer, nullable=False, default=0)
    total_score = Column(BigInteger, nullable=False, default=0)
    total_distance = Column(Float, nullable=False, default=0.0)
    total_coins = Column(Integer, nullable=False, default=0)
    total_playtime = Column(Float, nullable=False, default=0.0)        # seconds

    scores = relationship("GameScore", back_populates="player", cascade="all, delete-orphan")


class GameScore(Base):
    __tablename__ = "game_scores"

    id = Column(Integer, primary_key=True, index=True)
    player_id = Column(Integer, ForeignKey("players.id", ondelete="CASCADE"), nullable=False)
    score = Column(Integer, nullable=False)
    distance = Column(Float, nullable=False)
    coins = Column(Integer, nullable=False, default=0)
    obstacles_avoided = Column(Integer, nullable=False, default=0)
    level = Column(Integer, nullable=False, default=1)
    duration = Column(Float, nullable=False)                           # seconds of play
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    player = relationship("Player", back_populates="scores")

    __table_args__ = (Index("ix_scores_player_created", "player_id", "created_at"),)
