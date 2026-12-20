import base64
import hashlib
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import settings

_PREFIX = "enc:v1:"
_NONCE_BYTES = 12


def _derive_aes_key() -> bytes:
    secret = (settings.ENV_ENCRYPTION_KEY or "").encode("utf-8")
    return hashlib.sha256(secret).digest()


def _build_aad(project_id: str, env_key: str) -> bytes:
    return f"{project_id}:{env_key}".encode("utf-8")


def encrypt_env_value(plaintext: str, project_id: str, env_key: str) -> str:
    aes = AESGCM(_derive_aes_key())
    nonce = os.urandom(_NONCE_BYTES)
    aad = _build_aad(project_id, env_key)
    ciphertext = aes.encrypt(nonce, plaintext.encode("utf-8"), aad)
    blob = base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii")
    return f"{_PREFIX}{blob}"


def decrypt_env_value(stored: str, project_id: str, env_key: str) -> str:
    if not stored.startswith(_PREFIX):
        return stored
    encoded = stored.removeprefix(_PREFIX)
    raw = base64.urlsafe_b64decode(encoded.encode("ascii"))
    nonce, ciphertext = raw[:_NONCE_BYTES], raw[_NONCE_BYTES:]
    aes = AESGCM(_derive_aes_key())
    aad = _build_aad(project_id, env_key)
    plaintext_bytes = aes.decrypt(nonce, ciphertext, aad)
    return plaintext_bytes.decode("utf-8")
