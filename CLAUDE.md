# Lavaderos · control diario (Galp Almassora)

App web móvil (HTML/JS sin build) para apuntar los contadores diarios del lavadero. Datos compartidos en directo y exportación a la plantilla Excel anual.

## Estructura
- `index.html`, `styles.css`, `app.js`: interfaz (pestañas Día, Mes, Excel, Ajustes y la guía "?")
- `logic.js`: máquinas y cálculos. Las mismas reglas que la plantilla:
  - Túneles y boxes: se apunta el contador final; pasos = final − inicial; ventas TPV = pasos − pruebas.
  - Filas ORAIN (tarjeta): pruebas = pasos.
  - **Aspirador 1**: se apuntan los PASOS del día; final = inicial + pasos.
  - Resto de aspiradores y bayetas: contador final. **El Aspirador 4 no existe.**
  - `inicial` en una lectura = contador inicial ajustado a mano (viene del Excel antiguo).
- `export.js`: rellena `plantilla.xlsx` editando el XML (conserva fórmulas, protección y logo).
- `importer.js`: lee un Excel de control diario (plantilla nueva o antigua) detectando las máquinas por su nombre.
- `store.js`: guardado. Supabase si `config.js` tiene URL y clave; si no, el modo Claude (artefacto) o el modo prueba (localStorage).
- `supabase.sql`: tablas `lecturas` y `ajustes`, seguridad por filas y realtime.

## Supabase
- Entrar: con correo (Supabase Auth) o con nombre. El nombre lo resuelve la Edge Function `entrar`
  (`supabase/functions/entrar/index.ts`, desplegada): busca `user_metadata.nombre`, inicia sesión en el servidor
  y devuelve la sesión; ningún correo llega a la página. La primera vez se entra con correo y la app pide el nombre.
- Publicación: Cloudflare Pages (proyecto `lavaderos-almassora`), se despliega solo con cada push a `main`.
Proyecto `knszttigwmysviktoonq`, conectado por el MCP de `.mcp.json` (autenticar con `/mcp`).

## Pendiente
1. Crear el proyecto de Supabase, ejecutar `supabase.sql`, crear el usuario de la estación y desactivar los registros nuevos.
2. Poner la URL y la clave anon en `config.js`.
3. Publicar como sitio estático (GitHub Pages, Cloudflare Pages o Netlify).
4. Importar el Excel de 2026 desde la pestaña Excel (una sola vez).

## Probar en local
`python3 -m http.server 8000` y abrir http://localhost:8000 (sin config entra en modo prueba).
