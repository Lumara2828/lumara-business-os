"""Limite de pedidos por IP (memória do processo — correcto para um único
worker; com várias réplicas usar storage_uri partilhado, ex.: Redis)."""
from slowapi import Limiter
from slowapi.util import get_remote_address

limiter = Limiter(key_func=get_remote_address)


import threading
import time
from collections import deque


class Janela:
    """Limite simples por chave arbitrária (ex.: IP + email no login), para que uma
    pessoa a errar a palavra-passe não bloqueie as colegas na mesma rede Wi-Fi."""

    def __init__(self, maximo: int, segundos: int):
        self.maximo, self.segundos = maximo, segundos
        self._registos: dict[str, deque] = {}
        self._lock = threading.Lock()

    def permitir(self, chave: str) -> bool:
        agora = time.monotonic()
        with self._lock:
            if len(self._registos) > 10_000:  # limpeza ocasional
                self._registos = {k: v for k, v in self._registos.items() if v and agora - v[-1] < self.segundos}
            fila = self._registos.setdefault(chave, deque())
            while fila and agora - fila[0] >= self.segundos:
                fila.popleft()
            if len(fila) >= self.maximo:
                return False
            fila.append(agora)
            return True

    def limpar(self) -> None:
        with self._lock:
            self._registos.clear()
