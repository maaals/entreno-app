# Entreno

PWA de entrenamiento (fuerza, carrera y Hyrox) sin paso de compilación: HTML, CSS y JavaScript con módulos ES.

Este repositorio solo contiene código. Los datos viven en un repositorio privado aparte y la app los lee con la API de GitHub usando un token que se guarda únicamente en el navegador de cada dispositivo.

## Validar un plan semanal

```
node scripts/validar-plan.mjs ruta/a/semana-XX.json
```

El mismo validador (`js/validador.js`) lo usa la app al importar un plan desde Ajustes.
