# Utilidad de parcheo: lee un archivo (CRLF o LF), trabaja siempre con \n y al guardar respeta el fin de línea original.
import io
import os
BASE = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')).replace(os.sep, '/') + '/'  # carpeta del proyecto (dos niveles arriba de docs/herramientas)

class Patch:
    def __init__(self, name):
        self.path = BASE + name
        raw = open(self.path, 'rb').read().decode('utf-8')
        self.crlf = '\r\n' in raw
        if self.crlf:
            assert raw.count('\n') == raw.count('\r\n'), 'fin de línea mezclado en ' + name
            raw = raw.replace('\r\n', '\n')
        else:
            assert '\r' not in raw, 'CR suelto en ' + name
        self.s = raw
        self.name = name

    def rep(self, old, new, count=1):
        n = self.s.count(old)
        assert n == count, (self.name, 'esperaba %d coincidencias y hay %d' % (count, n), old[:120])
        self.s = self.s.replace(old, new)

    def between(self, start, end, new, include_end=False):
        """Reemplaza desde `start` (incluido) hasta `end` (excluido, o incluido) por `new`."""
        i = self.s.index(start)
        assert self.s.count(start) == 1, (self.name, 'inicio repetido', start[:80])
        j = self.s.index(end, i + len(start))
        if include_end:
            j += len(end)
        self.s = self.s[:i] + new + self.s[j:]

    def save(self):
        out = self.s.replace('\n', '\r\n') if self.crlf else self.s
        open(self.path, 'wb').write(out.encode('utf-8'))
        return len(self.s.split('\n'))
