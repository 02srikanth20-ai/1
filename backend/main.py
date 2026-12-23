"""SPACE ESCAPE - FastAPI backend."""
import logging
import os
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
import jwt
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

load_dotenv()

import models  # noqa: E402  (must come after load_dotenv)
import schemas  # noqa: E402
from database import Base, engine, get_db  # noqa: E402

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("space-escape")

SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-change-me")
TOKEN_EXPIRE_HOURS = int(os.getenv("TOKEN_EXPIRE_HOURS", "168"))
ALGORITHM = "HS256"
if SECRET_KEY == "dev-secret-change-me":
    log.warning("SECRET_KEY is not set - using an insecure development key.")

ALLOWED_ORIGINS = [o.strip().rstrip("/") for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()]


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)  # creates tables on first start
    yield


app = FastAPI(title="Space Escape API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,          # we use Bearer tokens, not cookies
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    max_age=600,
)


# ---------------------------------------------------------------- errors
@app.exception_handler(SQLAlchemyError)
async def db_error_handler(request: Request, exc: SQLAlchemyError):
    log.exception("Database error: %s", exc)
    return JSONResponse(status_code=500, content={"detail": "Database error. Please try again."})


# ---------------------------------------------------------------- helpers
bearer = HTTPBearer(auto_error=False)
_DUMMY_HASH = bcrypt.hashpw(b"dummy-password", bcrypt.gensalt()).decode()
_hits = defaultdict(deque)


def rate_limit(request: Request, bucket: str, limit: int = 10, window: int = 60) -> None:
    """Very small in-memory limiter for login/register (per client IP)."""
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    ip = forwarded or (request.client.host if request.client else "unknown")
    q = _hits[(bucket, ip)]
    now = time.monotonic()
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(status_code=429, detail="Too many attempts. Please wait a minute and try again.")
    q.append(now)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed.encode("utf-8"))
    except ValueError:
        return False


def create_token(player_id: int) -> str:
    exp = datetime.now(timezone.utc) + timedelta(hours=TOKEN_EXPIRE_HOURS)
    return jwt.encode({"sub": str(player_id), "exp": exp}, SECRET_KEY, algorithm=ALGORITHM)


def current_player(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer),
    db: Session = Depends(get_db),
) -> models.Player:
    if creds is None:
        raise HTTPException(status_code=401, detail="Please sign in to do that.",
                            headers={"WWW-Authenticate": "Bearer"})
    try:
        payload = jwt.decode(creds.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        player_id = int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(status_code=401, detail="Your session has expired. Please sign in again.",
                            headers={"WWW-Authenticate": "Bearer"})
    player = db.get(models.Player, player_id)
    if player is None:
        raise HTTPException(status_code=401, detail="Account not found. Please sign in again.")
    return player


def as_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def rank_of(db: Session, best_score: int) -> Optional[int]:
    if best_score <= 0:
        return None
    higher = db.query(func.count(models.Player.id)).filter(models.Player.best_score > best_score).scalar()
    return int(higher) + 1


# ------------------------------------------------------- score validation
# These limits mirror the game rules in frontend/game.js. A legitimate run can
# never exceed them, so anything above is rejected instead of trusted.
MAX_SCORE_PER_SECOND = 70      # survival (10/s) + distance (0.1/m) with double score
MAX_DISTANCE_PER_SECOND = 240  # top speed 80 u/s x boost 1.6 x speed pickup 1.5 = 192
MAX_COINS_PER_SECOND = 5
MAX_AVOIDED_PER_SECOND = 4
MIN_DURATION = 3.0
FIRST_RUN_GRACE = 900          # seconds: a guest may play before creating an account
RUN_GRACE = 15                 # seconds of clock slack between submissions


def validate_run(run: schemas.ScoreSubmit, player: models.Player, db: Session) -> None:
    d = run.duration
    problems = []

    if d < MIN_DURATION:
        problems.append("run was too short to count")
    if run.distance > d * MAX_DISTANCE_PER_SECOND + 50:
        problems.append("distance is higher than possible for this duration")
    if run.coins > d * MAX_COINS_PER_SECOND + 5:
        problems.append("too many coins for this duration")
    if run.obstacles_avoided > d * MAX_AVOIDED_PER_SECOND + 5:
        problems.append("too many obstacles avoided for this duration")
    if run.level > 2 + int(d // 20):
        problems.append("level does not match the run length")
    max_score = d * MAX_SCORE_PER_SECOND + run.coins * 100 + run.obstacles_avoided * 50 + 100
    if run.score > max_score:
        problems.append("score is higher than possible for this run")

    # A run cannot last longer than the real time that has passed since the
    # player's previous submission (or since the account was created).
    last = db.query(func.max(models.GameScore.created_at)).filter(
        models.GameScore.player_id == player.id).scalar()
    now = datetime.now(timezone.utc)
    if last is not None:
        elapsed, allowance = (now - as_utc(last)).total_seconds(), RUN_GRACE
    else:
        elapsed, allowance = (now - as_utc(player.created_at)).total_seconds(), FIRST_RUN_GRACE
    if d > elapsed + allowance:
        problems.append("run length does not match the time that has passed")

    if problems:
        raise HTTPException(status_code=422, detail="Score rejected: " + "; ".join(problems) + ".")


# ---------------------------------------------------------------- routes
@app.get("/health", tags=["system"])
def health(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError:
        return JSONResponse(status_code=503, content={"status": "error", "database": "unreachable"})
    return {"status": "ok", "database": "connected", "time": datetime.now(timezone.utc).isoformat()}


@app.post("/api/register", response_model=schemas.AuthResponse, status_code=201, tags=["auth"])
def register(body: schemas.RegisterRequest, request: Request, db: Session = Depends(get_db)):
    rate_limit(request, "register", limit=8)
    key = body.username.lower()
    if db.query(models.Player.id).filter(models.Player.username_key == key).first():
        raise HTTPException(status_code=409, detail="That username is taken. Try another one.")
    player = models.Player(username=body.username, username_key=key,
                           password_hash=hash_password(body.password))
    db.add(player)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="That username is taken. Try another one.")
    db.refresh(player)
    return schemas.AuthResponse(token=create_token(player.id), player=schemas.PlayerOut.model_validate(player))


@app.post("/api/login", response_model=schemas.AuthResponse, tags=["auth"])
def login(body: schemas.LoginRequest, request: Request, db: Session = Depends(get_db)):
    rate_limit(request, "login", limit=10)
    player = db.query(models.Player).filter(models.Player.username_key == body.username.strip().lower()).first()
    ok = verify_password(body.password, player.password_hash if player else _DUMMY_HASH)
    if not player or not ok:
        raise HTTPException(status_code=401, detail="Wrong username or password.")
    return schemas.AuthResponse(token=create_token(player.id), player=schemas.PlayerOut.model_validate(player))


@app.post("/api/scores", response_model=schemas.ScoreSubmitResponse, status_code=201, tags=["scores"])
def submit_score(run: schemas.ScoreSubmit, db: Session = Depends(get_db),
                 player: models.Player = Depends(current_player)):
    validate_run(run, player, db)

    record = models.GameScore(player_id=player.id, score=run.score, distance=run.distance, coins=run.coins,
                              obstacles_avoided=run.obstacles_avoided, level=run.level, duration=run.duration)
    db.add(record)

    is_best = run.score > player.best_score
    if is_best:
        player.best_score = run.score
    player.games_played += 1
    player.total_score += run.score
    player.total_distance += run.distance
    player.total_coins += run.coins
    player.total_playtime += run.duration
    db.commit()
    db.refresh(record)
    db.refresh(player)

    return schemas.ScoreSubmitResponse(
        score=schemas.ScoreOut.model_validate(record),
        is_personal_best=is_best,
        personal_best=player.best_score,
        rank=rank_of(db, player.best_score),
    )


@app.get("/api/scores/{player_id}", response_model=schemas.ScoreHistory, tags=["scores"])
def player_scores(player_id: int, limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0),
                  db: Session = Depends(get_db)):
    player = db.get(models.Player, player_id)
    if player is None:
        raise HTTPException(status_code=404, detail="Player not found.")
    q = db.query(models.GameScore).filter(models.GameScore.player_id == player_id)
    total = q.count()
    rows = q.order_by(models.GameScore.created_at.desc(), models.GameScore.id.desc()).offset(offset).limit(limit).all()
    return schemas.ScoreHistory(player_id=player_id, total=total, personal_best=player.best_score,
                                scores=[schemas.ScoreOut.model_validate(r) for r in rows])


@app.get("/api/leaderboard", response_model=list[schemas.LeaderboardEntry], tags=["scores"])
def leaderboard(limit: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)):
    rows = (db.query(models.Player).filter(models.Player.best_score > 0)
            .order_by(models.Player.best_score.desc(), models.Player.created_at.asc(), models.Player.id.asc())
            .limit(limit).all())
    return [schemas.LeaderboardEntry(rank=i + 1, player_id=p.id, username=p.username,
                                     best_score=p.best_score, games_played=p.games_played)
            for i, p in enumerate(rows)]


@app.get("/api/player/{player_id}", response_model=schemas.PlayerProfile, tags=["players"])
def player_profile(player_id: int, db: Session = Depends(get_db)):
    p = db.get(models.Player, player_id)
    if p is None:
        raise HTTPException(status_code=404, detail="Player not found.")
    avg = (p.total_score / p.games_played) if p.games_played else 0.0
    return schemas.PlayerProfile(
        id=p.id, username=p.username, best_score=p.best_score, games_played=p.games_played,
        created_at=p.created_at, total_score=p.total_score, total_distance=p.total_distance,
        total_coins=p.total_coins, total_playtime=p.total_playtime,
        average_score=round(avg, 1), rank=rank_of(db, p.best_score),
    )


@app.get("/api/stats", response_model=schemas.GlobalStats, tags=["players"])
def global_stats(db: Session = Depends(get_db)):
    players = db.query(func.count(models.Player.id)).scalar() or 0
    games, top, dist, playtime = db.query(
        func.count(models.GameScore.id), func.max(models.GameScore.score),
        func.coalesce(func.sum(models.GameScore.distance), 0.0),
        func.coalesce(func.sum(models.GameScore.duration), 0.0)).one()
    return schemas.GlobalStats(total_players=players, total_games=games or 0, top_score=top or 0,
                               total_distance=float(dist), total_playtime=float(playtime))


@app.get("/", include_in_schema=False)
def root():
    return {"name": "Space Escape API", "docs": "/docs", "health": "/health"}
