# Lavaderos · app de control diario

App web para el móvil. Varias personas apuntan los contadores y todas ven lo mismo en directo. Descarga el Excel con la plantilla anual cuando se quiera.
Coste: 0 €. No usa tu servidor.

- **Página**: Cloudflare Pages (gratis)
- **Datos y usuarios**: Supabase (plan gratuito)
- **Excel**: se genera en el propio móvil a partir de `plantilla.xlsx`

Sin configurar Supabase funciona en **modo prueba**: los datos se guardan solo en ese móvil. Sirve para enseñarla.

---

## 1. Supabase (datos compartidos)

1. Crea una cuenta en https://supabase.com y un proyecto nuevo (región Europa).
2. **SQL Editor → New query**: pega todo `supabase.sql` y pulsa **Run**.
3. **Authentication → Users → Add user → Create new user**: crea el usuario de la estación (por ejemplo `lavadero.almassora@...`) con contraseña. Marca "Auto confirm user".
4. **Authentication → Sign In / Providers**: desactiva **Allow new users to sign up**, para que nadie más pueda crearse cuenta.
5. **Project Settings → API**: copia la **Project URL** y la clave **anon / publishable**. Pégalas en `config.js`.

La clave anon puede ir en la página: sin iniciar sesión no se puede leer ni escribir nada (lo impide la seguridad por filas del SQL).

> Supabase pausa los proyectos gratuitos que no tienen actividad en una semana. Con uso diario no pasa. Si se pausara, los datos no se pierden y se reactiva desde el panel.

## 2. Cloudflare Pages (publicar la app)

1. Crea una cuenta en https://dash.cloudflare.com.
2. **Workers & Pages → Create → Pages → Upload assets**.
3. Ponle nombre (por ejemplo `lavaderos-almassora`) y arrastra **el contenido de esta carpeta** (no la carpeta, lo de dentro).
4. Te da una dirección tipo `https://lavaderos-almassora.pages.dev`.

Para actualizar: vuelve a subir los archivos (Create deployment).

## 3. En cada móvil

1. Abre la dirección en Safari (iPhone) o Chrome (Android).
2. Añádela a la pantalla de inicio: iPhone **Compartir → Añadir a pantalla de inicio**; Android **⋮ → Añadir a pantalla de inicio**.
3. Entra con su nombre, y el correo y la contraseña de la estación. El nombre sirve para saber quién apuntó cada dato.

## 4. Primera vez

**Ajustes → Contadores de partida**: apunta lo que marca cada contador antes de empezar, y el contador real de partida de los aspiradores. A partir de ahí cada día se encadena solo.

---

## Cómo funciona

- **Túneles y boxes**: se apunta el contador final. Pasos = final − inicial; ventas TPV = pasos − pruebas. En las filas ORAIN, pruebas = pasos.
- **Aspirador 1**: se apuntan los **pasos** del día; el final = inicial + pasos.
- **Resto de aspiradores y bayetas**: se apunta el contador final.
- **Aspirador 4**: no existe.
- **Avisos**: sale en rojo si el final es menor que el inicial, si hay más pruebas que pasos o si los pasos de un día son exageradamente altos. Esas líneas no suman en los totales hasta corregirlas.
- **Sin cobertura**: lo apuntado se guarda en el móvil y se envía solo al volver la conexión (arriba sale "X sin enviar").
- **Excel**: pestaña Excel → año → Descargar. Rellena la plantilla anual de siempre. Las fórmulas se calculan al abrirlo con Excel. El 29 de febrero no cabe en la plantilla.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html`, `styles.css`, `app.js` | La app |
| `logic.js` | Las cuentas (las mismas que la plantilla) |
| `export.js` | Relleno de la plantilla Excel |
| `store.js` | Guardado en Supabase o modo prueba |
| `config.js` | **Aquí van la URL y la clave de Supabase** |
| `plantilla.xlsx` | Plantilla anual vacía |
| `supabase.sql` | Tablas y permisos |
| `vendor/` | Librerías (supabase-js, JSZip), incluidas para no depender de terceros |
