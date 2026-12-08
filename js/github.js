// Cliente mínimo de la API REST de GitHub (contents) para el repo de datos.

export class GitHubError extends Error {
  /** tipo: 'token' | 'conflicto' | 'noencontrado' | 'red' | 'limite' | 'otro' */
  constructor(mensaje, tipo, status) {
    super(mensaje);
    this.tipo = tipo;
    this.status = status;
  }
}

// ---------- base64 en UTF-8 (tildes, ñ, «×», «·», «º») ----------

export function b64Codificar(texto) {
  const bytes = new TextEncoder().encode(texto);
  let bin = '';
  const TROZO = 0x8000;
  for (let i = 0; i < bytes.length; i += TROZO) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + TROZO));
  }
  return btoa(bin);
}

export function b64Decodificar(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

// ---------- cliente ----------

export function crearCliente({ owner, repo, token, apiBase = 'https://api.github.com' }) {
  const base = apiBase.replace(/\/$/, '');
  const rutaURL = (path) => path.split('/').map(encodeURIComponent).join('/');

  async function peticion(metodo, url, cuerpo) {
    let res;
    try {
      res = await fetch(base + url, {
        method: metodo,
        cache: 'no-store',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
        },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      });
    } catch (e) {
      throw new GitHubError('Sin conexión con GitHub', 'red', 0);
    }
    if (res.ok) return res.status === 204 ? null : res.json();

    let detalle = '';
    try {
      detalle = (await res.json()).message || '';
    } catch {
      /* sin cuerpo */
    }
    const s = res.status;
    if (s === 401) throw new GitHubError('El token no es válido o ha caducado', 'token', s);
    if (s === 403 || s === 429) {
      if (res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(detalle)) {
        throw new GitHubError('Límite de peticiones de GitHub alcanzado; se reintentará más tarde', 'limite', s);
      }
      throw new GitHubError('El token no tiene permiso de escritura en el repositorio (necesita Contents: Read and write)', 'token', s);
    }
    if (s === 404) throw new GitHubError(`No encontrado: ${url}`, 'noencontrado', s);
    if (s === 409) throw new GitHubError('Conflicto: el archivo cambió en GitHub', 'conflicto', s);
    if (s === 422 && /sha/i.test(detalle)) throw new GitHubError('Conflicto: versión del archivo desactualizada', 'conflicto', s);
    throw new GitHubError(`Error de GitHub ${s}${detalle ? ': ' + detalle : ''}`, 'otro', s);
  }

  return {
    owner,
    repo,

    /** Lee un archivo de texto. Devuelve {texto, sha} o null si no existe. */
    async leer(path) {
      try {
        const r = await peticion('GET', `/repos/${owner}/${repo}/contents/${rutaURL(path)}`);
        if (Array.isArray(r)) throw new GitHubError(`${path} es una carpeta`, 'otro', 200);
        let texto;
        if (r.content || r.size === 0) texto = b64Decodificar(r.content || '');
        else {
          // Archivos de más de 1 MB: la API no trae el contenido; usamos blobs.
          const blob = await peticion('GET', `/repos/${owner}/${repo}/git/blobs/${r.sha}`);
          texto = b64Decodificar(blob.content);
        }
        return { texto, sha: r.sha };
      } catch (e) {
        if (e.tipo === 'noencontrado') return null;
        throw e;
      }
    },

    /** Lista una carpeta: [{name, path, sha}] (vacía si no existe). */
    async listar(path) {
      try {
        const r = await peticion('GET', `/repos/${owner}/${repo}/contents/${rutaURL(path)}`);
        return Array.isArray(r) ? r.map(({ name, path: p, sha, type }) => ({ name, path: p, sha, type })) : [];
      } catch (e) {
        if (e.tipo === 'noencontrado') return [];
        throw e;
      }
    },

    /** Crea o actualiza un archivo. sha = versión actual (null si es nuevo). Devuelve el sha nuevo. */
    async escribir(path, texto, sha, mensaje) {
      const cuerpo = { message: mensaje, content: b64Codificar(texto) };
      if (sha) cuerpo.sha = sha;
      const r = await peticion('PUT', `/repos/${owner}/${repo}/contents/${rutaURL(path)}`, cuerpo);
      return r.content.sha;
    },

    /** Borra un archivo (sha = su versión actual). */
    async borrar(path, sha, mensaje) {
      await peticion('DELETE', `/repos/${owner}/${repo}/contents/${rutaURL(path)}`, { message: mensaje, sha });
    },

    /** Comprueba token y repo. Devuelve info del repo. */
    async probar() {
      try {
        return await peticion('GET', `/repos/${owner}/${repo}`);
      } catch (e) {
        if (e.tipo === 'noencontrado') {
          throw new GitHubError(`No encuentro ${owner}/${repo}. Revisa el usuario y el repo, y que el token tenga acceso a ese repositorio.`, 'token', 404);
        }
        throw e;
      }
    },
  };
}
