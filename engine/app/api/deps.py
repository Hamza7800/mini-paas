import json
from collections.abc import Generator

import docker
import jwt
import redis
from docker.errors import DockerException
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWTError
from jwt.algorithms import ECAlgorithm, OKPAlgorithm, RSAAlgorithm
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.redis import redis_client
from app.db.session import SessionLocal
from app.models.user import Jwks, User

_docker_client: docker.DockerClient | None = None
security = HTTPBearer()


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_redis() -> redis.Redis:
    return redis_client


def get_docker() -> docker.DockerClient:
    global _docker_client
    if _docker_client is None:
        try:
            _docker_client = docker.from_env()
        except DockerException as err:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Docker daemon is not running: {err}",
            )
    return _docker_client


def _load_public_key(jwk_json_str: str):
    jwk_dict = json.loads(jwk_json_str)
    kty = jwk_dict.get("kty")
    if kty == "OKP":
        return OKPAlgorithm.from_jwk(jwk_json_str)
    if kty == "RSA":
        return RSAAlgorithm.from_jwk(jwk_json_str)
    if kty == "EC":
        return ECAlgorithm.from_jwk(jwk_json_str)
    raise ValueError(f"Unsupported key type: {kty}")


def get_current_user(
        credentials: HTTPAuthorizationCredentials = Depends(security),
        db: Session = Depends(get_db),
) -> User:
    token = credentials.credentials

    try:
        unverified_header = jwt.get_unverified_header(token)
        kid = unverified_header.get("kid")
        if not kid:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token missing kid",
            )

        jwk_row = db.get(Jwks, kid)
        if not jwk_row:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Unknown signing key",
            )

        public_key = _load_public_key(jwk_row.public_key)

        payload = jwt.decode(
            token,
            public_key,
            algorithms=["EdDSA", "RS256", "ES256"],
            issuer=settings.BETTER_AUTH_URL,
            audience=settings.BETTER_AUTH_URL,
            leeway=60
        )
    except HTTPException:
        raise
    except PyJWTError as err:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired token: {err}",
        )
    except Exception as err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Auth verification error: {err}",
        )

    user_id: str | None = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token missing user ID",
        )

    user = db.get(User, user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
        )

    return user

# import redis
# import docker
# import jwt
# from jwt import PyJWKClient, PyJWKError
# from docker.errors import DockerException
# from fastapi import HTTPException, status, Depends
# from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
# from collections.abc import Generator
# from sqlalchemy.orm import Session

# from app.core.config import settings
# from app.db.session import SessionLocal
# from app.core.redis import redis_client
# from app.models.user import User

# _docker_client: docker.DockerClient | None = None

# security = HTTPBearer()
# jwks_client = PyJWKClient(f"{settings.BETTER_AUTH_URL}/api/auth/jwks", cache_keys=True)


# def get_db() -> Generator[Session, None, None]:
#     db = SessionLocal()
#     try:
#         yield db
#     finally:
#         db.close()


# def get_redis() -> redis.Redis:
#     return redis_client


# def get_docker() -> docker.DockerClient:
#     global _docker_client
#     if _docker_client is None:
#         try:
#             _docker_client = docker.from_env()
#         except DockerException as err:
#             raise HTTPException(
#                 status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
#                 detail=f"Docker daemon is not running: {err}",
#             )
#     return _docker_client


# def get_current_user(
#         credentials: HTTPAuthorizationCredentials = Depends(security),
#         db: Session = Depends(get_db)
# ):
#     token = credentials.credentials
#     try:
#         signing_key = jwks_client.get_signing_key_from_jwt(token)
#         payload = jwt.decode(
#             token,
#             signing_key.key,
#             algorithms=["EdDSA", "RS256", "ES256"],
#             issuer=settings.BETTER_AUTH_URL,
#             audience=settings.BETTER_AUTH_URL
#         )
#     except PyJWKError as err:
#         raise HTTPException(
#             status_code=status.HTTP_401_UNAUTHORIZED,
#             detail=f"Invalid or expired token: {err}",
#         )
#     user_id: str | None = payload.get("sub")
#     if not user_id:
#         raise HTTPException(
#             status_code=status.HTTP_401_UNAUTHORIZED,
#             detail="Token missing user ID",
#         )

#     user = db.get(User, user_id)
#     if not user:
#         raise HTTPException(
#             status_code=status.HTTP_401_UNAUTHORIZED,
#             detail="User not found"
#         )
#     return user
