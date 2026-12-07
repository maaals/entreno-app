// IndexedDB: almacén local, la fuente de verdad del dispositivo.
//  - kv:        configuración, planes, dieta, historial, estado de sincronización…
//  - registros: todo lo que registro (keyPath "id", índice por semana)

const NOMBRE = 'entreno';
const VERSION = 1;
let dbPromesa = null;

function abrir() {
  if (dbPromesa) return dbPromesa;
  dbPromesa = new Promise((resolve, reject) => {
    const req = indexedDB.open(NOMBRE, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('registros')) {
        const s = db.createObjectStore('registros', { keyPath: 'id' });
        s.createIndex('semana', 'semana');
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Si otra pestaña actualiza la versión de la base de datos, cerramos.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => console.warn('IndexedDB bloqueada por otra pestaña');
  });
  return dbPromesa;
}

function promesa(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(store, modo, fn) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, modo);
    const s = t.objectStore(store);
    let res;
    Promise.resolve(fn(s)).then((r) => (res = r), reject);
    t.oncomplete = () => resolve(res);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

// ---------- kv ----------
export const kvGet = (k) => tx('kv', 'readonly', (s) => promesa(s.get(k)));
export const kvSet = (k, v) => tx('kv', 'readwrite', (s) => promesa(s.put(v, k)));
export const kvDel = (k) => tx('kv', 'readwrite', (s) => promesa(s.delete(k)));
export const kvClaves = () => tx('kv', 'readonly', (s) => promesa(s.getAllKeys()));

// ---------- registros ----------
export const regGet = (id) => tx('registros', 'readonly', (s) => promesa(s.get(id)));
export const regTodos = () => tx('registros', 'readonly', (s) => promesa(s.getAll()));
export const regSemana = (n) => tx('registros', 'readonly', (s) => promesa(s.index('semana').getAll(n)));
export const regPut = (r) => tx('registros', 'readwrite', (s) => promesa(s.put(r)));
export const regPutMuchos = (lista) =>
  tx('registros', 'readwrite', (s) => Promise.all(lista.map((r) => promesa(s.put(r)))));

/** Pide al navegador que no borre los datos (importante en iOS). */
export async function pedirPersistencia() {
  try {
    if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* sin soporte */
  }
}
