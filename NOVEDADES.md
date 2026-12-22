# Novedades de la rama `folio-ideas`

Lo que esta rama agrega a PlotPot, con algunas ideas tomadas de **Folio**, nuestro
editor Markdown con estilo de manual de rol. Cada entrada nueva se marca así:

- en el commit, con el prefijo `Nuevo:`, `Cambio:` o `Arreglo:`;
- en el código, con un comentario `Nuevo (rama folio-ideas)` donde empieza;
- en esta lista.

## Importar Markdown como grupos e ítems

**Nuevo.** En el menú **⋯** de un mundo propio, la opción **Import Markdown…** carga un
`.md` (o `.txt`) y abre una vista previa antes de crear nada.

- **Vos elegís qué título es grupo y cuál es ítem** (por ejemplo `##` y `###`). Al lado
  de cada nivel se ve cuántos títulos de ese nivel tiene el archivo. La sugerencia
  inicial toma un `#` solo como título del documento.
- **Solo esos dos niveles cortan.** Cualquier otro título (`####`, o un `#` arriba de
  todo) queda como texto del bloque donde cae.
- **Agrega, nunca borra.** Si ya hay un grupo de tarjetas o grafo con ese nombre, los
  ítems se suman al final; si no, se crea un grupo nuevo de tarjetas. Una intro solo
  se escribe si el grupo no tenía.
- **El texto antes del primer título** se muestra aparte y solo va al final del Inicio
  si tildás la casilla.
- **Imágenes embebidas, afuera.** Las que vienen adentro del texto (`data:image/…`, como
  las que deja Folio al convertir un Word) no se importan: cada una queda como
  `[image omitted: descripción]` y la vista previa avisa cuántas son y cuánto pesaban.
  Las imágenes por link (`https://…`) se mantienen. Así el mundo no se infla: en la
  prueba, 3 imágenes eran 1,7 MB y sin ellas los 4 ítems sumaron 10 KB.
- **Ítems sin grupo** (o con "None" como nivel de grupo) van al grupo que escribas en
  el campo de la derecha; por defecto, el nombre del archivo.
- **Archivos:** `js/core/import-md.js` (dividir, sugerir niveles, agregar),
  `js/content/import-preview.js` (la pantalla), botón en `index.html`,
  `world-menu.js` y `chrome.js`, estilos en `components.css`, 15 casos en `selftest.js`.

## Importar Word (`.docx`)

**Nuevo.** En el menú **⋯**, **Import Word…** (con un triángulo amarillo ⚠, porque se
pierde formato) convierte un `.docx` a Markdown como hace Folio y abre la misma vista
previa que Import Markdown: nada se agrega hasta tocar **Create**.

- **Antes de elegir el archivo** aparece un aviso con lo que no se conserva: letra,
  tamaños, colores, resaltado, subrayado y alineación; encabezados, pies, comentarios,
  control de cambios, cuadros de texto y formas; celdas combinadas; las imágenes de
  adentro del archivo; el diseño de página. **Cancel** no hace nada.
- **Lo que sí pasa:** títulos, párrafos, negrita, cursiva, listas, links y tablas. Los
  saltos de página y de columna de Word se vuelven `\page` y `\column`. Una tabla de
  una sola celda (como Word suele dibujar una nota) se vuelve una cita, que el libro
  muestra como recuadro.
- Las imágenes incrustadas se sacan con el mismo aviso que en Markdown.
- **Librerías:** mammoth, turndown (con su plugin de tablas) y jszip, las mismas
  versiones que Folio, guardadas en `lib/vendor/`. Se cargan recién al importar.
- **Archivos:** `js/core/docx.js` (nuevo), `js/widgets/warn-dialog.js` (nuevo, el
  aviso), `icons.js` (el triángulo), `index.html`, `world-menu.js`, `chrome.js`,
  `import-preview.js`, estilos en `social.css`, 1 caso en `selftest.js`.

## Exportar a Word (`.docx`)

**Nuevo.** En el menú **⋯**, **Export Word…** (también con ⚠) baja el mundo entero como
`.docx`: el mismo texto que Export Markdown, armado con la librería `docx` (como Folio).
Lo pueden usar también los visitantes, igual que los otros exportar.

- **Antes de exportar** aparece el aviso con lo que no pasa a Word: el aspecto del libro
  (Word recibe una letra parecida y los títulos en rojo oscuro, no el pergamino); las
  imágenes, que siguen en la web y quedan como link "[Picture: …]"; transparente y
  espejo; las columnas (`\page` sí se vuelve página nueva); las referencias `#…#`, que
  quedan como texto; y la estructura del mundo: si se vuelve a importar ese Word, se
  agregan entidades nuevas en vez de actualizar estas.
- **Lo que sí pasa:** títulos, párrafos, negrita, cursiva, tachado, links, listas
  (también numeradas y anidadas), tablas, y las citas como recuadro de nota. Las tablas
  ocupan el ancho del texto, con las columnas parejas y **autoajuste** (Word después
  ensancha las que lo necesitan); sin esos anchos, Google Docs y LibreOffice las
  aplastaban a una letra por columna.
- Probado de ida y vuelta: exportar y volver a importar da el mismo texto, salvo lo que
  dice el aviso.
- **Librería:** `docx` 8.5.0 en `lib/vendor/`, cargada recién al exportar.
- **Archivos:** `docx.js` (`markdownToDocxBlob`), `index.html`, `world-menu.js`.

## Comandos ocultos (`\page`, `\column`, `\columns1`…`3`)

**Arreglo.** Las líneas `\page` y `\column` que trae un texto de Folio ya no se ven como
texto al leer (Cards, Expanded, intros, Inicio). Siguen guardadas tal cual, para que
una vista de libro pueda usarlas como cortes de página y de columna.

- **Se ocultan solo si están solas en su línea** (espacios al final permitidos). En
  medio de una frase, dentro de un bloque de código o con otro nombre (`\pages`,
  `\chapter`) quedan como texto.
- **En el editor se ven** como una marca gris con línea punteada, para poder borrarlas.
- **Es un diccionario:** `MD_HIDDEN_COMMANDS` en `js/core/markdown.js`. Para sumar
  otro comando se agrega una línea con su nombre y una descripción corta.
- **Archivos:** `markdown.js`, `md-live.js`, estilo `.md-cmd` en `components.css`,
  4 casos en `selftest.js`.

## Vista Book (libro)

**Nuevo.** Junto a **Cards** y **Expanded**, un tercer botón **Book** muestra el grupo
como un libro: hojas claras tamaño carta, con el texto a dos columnas. Como las otras
dos vistas, es una preferencia de quien lee: queda en el navegador y no cambia el mundo.

- **Nada se guarda aparte.** El libro se arma cada vez desde el grupo: título, intro y
  cada ítem como sección, en el mismo orden que las tarjetas.
- **Las hojas no crecen.** Siempre miden lo mismo (816 × 1056, carta). Cuando un
  párrafo no entra, pasa entero a la hoja siguiente: un párrafo nunca se corta, y un
  título no queda solo al pie de una hoja. Si un solo bloque es más grande que una
  hoja entera, la hoja se marca con un borde rojo punteado.
- **`\page`** empieza una hoja nueva y **`\column`** salta a la otra columna.
- **`\columns1`, `\columns2`, `\columns3`** cambian la cantidad de columnas desde donde
  están, aunque sea en medio de una hoja (por ejemplo, la intro a una columna y abajo
  dos). Siguen valiendo en las hojas siguientes hasta el próximo. Sin ninguno, el
  libro va a 2 columnas. Con 1 columna, `\column` empieza una hoja nueva.
- En una pantalla angosta, el libro entero se achica para entrar; las hojas no cambian.
- **Editar desde el libro.** En modo edición, al pasar el mouse se resalta la sección
  de cada ítem (y la intro del grupo). Un clic abre su texto en un panel al costado
  del libro, con el mismo editor que Expanded. Mientras escribís, el libro se vuelve a
  armar, así que se ve enseguida dónde caen los saltos. **Save** guarda solo ese
  texto, como en Expanded; el nombre y el orden del ítem se cambian en su página.
  Cerrar con cambios sin guardar pregunta antes. En pantallas angostas el panel queda
  pegado abajo.
- **Botones Insert** en el panel (nunca sobre la hoja, para no mover lo que estás
  mirando): uno por comando, con el comando tal cual se escribe (`\page`, `\column`,
  `\columns1`…) y su explicación al pasar el mouse. Lo ponen en una línea propia,
  después de la línea donde está el cursor. Salen del diccionario de comandos, así que
  un comando nuevo aparece solo. El libro y el editor comparten el ancho mitad y mitad.
- **Botón Image…** al final de los de Insert: pegás la dirección de una imagen
  (`https://…`) y, si querés, una descripción, y queda `![descripción](dirección)` en
  una línea propia donde estaba el cursor. Solo direcciones web: la imagen se enlaza,
  no se guarda en el mundo (un `data:` se rechaza, como al importar).
  Al **tocar una imagen** en el editor del libro, el mismo formulario se abre con su
  dirección y descripción, y el botón dice **Change**: se cambian sin perder el
  tamaño ni el fondo transparente.
- **Fondo transparente** para una imagen, como el "fundir" de Folio: en el panel del
  libro, al tocar una imagen aparece el botón **Transparent** en su esquina de arriba. Lo
  blanco de la imagen deja ver el pergamino. Se guarda en el título de la imagen
  (`![Mapa](url "transparent")`), así que no ocupa espacio; también se lee el
  `"fundir"` de Folio. Solo se nota en el libro: en Cards y Expanded la imagen se ve
  normal, y la palabra nunca aparece como texto al pasar el mouse. Archivos:
  `markdown.js` (`imgTitleStyles`, `imgTitleWith`), `md-live.js` (el botón).
- **Espejo:** al lado de **Transparent**, el botón **Mirror** invierte la imagen de
  izquierda a derecha. Se guarda igual, en el título (`"mirror"`), y se puede combinar
  con transparente (`"transparent mirror"`). A diferencia de transparente, el espejo
  se ve en todas las vistas, también en Cards y Expanded.
- **Mover párrafos e imágenes.** En modo edición, al pasar el mouse por un párrafo, una
  imagen, una lista, una cita o un comando aparece al costado una manija: **↑** y **↓**
  lo cambian de lugar con el de al lado, y arrastrando **⠿** se lo lleva a cualquier
  punto de la misma entidad (una línea marca dónde cae). En el celular aparece al
  tocar el bloque. Mover cambia el texto del editor como si lo escribieras: queda como
  cambio sin guardar, **Save** lo guarda, **Close** lo descarta y se puede deshacer.
  Solo cambia el orden de los bloques; el resto del texto queda igual. Por ahora no
  pasa de una entidad a otra. Archivos: `markdown.js` (`markdownBlocks`), `book.js`
  (`bookMoveBlock`, la manija).
- En un grupo de grafo, Book muestra los ítems en orden cronológico, sin el diagrama.
- **Aspecto de manual.** Fondo de pergamino, letra de libro con serifas, títulos en
  rojo oscuro y versalitas, los de tercer nivel con línea dorada. Las citas (`>`) se ven
  como recuadro de nota y las tablas con filas alternadas. Todo con CSS, sin imágenes
  ni fuentes descargadas.
- **Pie de página** con el nombre del grupo y el número, del lado de afuera como en un
  libro impreso (impares a la derecha, pares a la izquierda). Editar ese texto viene
  después.
- En el celular el libro entra entero achicado; para leer se agranda con dos dedos.
- **Archivos:** `js/content/group/book.js` (nuevo), `prefs.js`, `header.js`,
  `items.js`, `graph.js`, `markdown.js` (modo `mark` para los comandos), estilos en
  `components.css`, 15 casos en `selftest.js`.

## Entorno de pruebas local

**Nuevo.** Todo se puede probar en tu compu, sin tocar la base de datos real.

| Pieza | Qué es |
|---|---|
| `iniciar.bat` | Doble clic: levanta Supabase en Docker y abre PlotPot en <http://localhost:8000> |
| `dev/servidor.ps1` | Servidor de archivos mínimo en PowerShell (adaptado del de Folio). No hace falta Python |
| `supabase/` | Configuración del Supabase local (`npx supabase start`). Carga `supabase.sql` como esquema |
| `shared/config.js` | En `localhost` apunta al Supabase local; publicado, al de siempre |

Requisitos: **Docker Desktop** abierto y **Node.js** (para `npx`).

- **App:** <http://localhost:8000>. Creá una cuenta con cualquier mail inventado
  (por ejemplo `ana@prueba.local`) y contraseña: en local no se piden confirmaciones.
  Google y GitHub no funcionan en local.
- **Panel de la base (Supabase Studio):** <http://localhost:54323>, en
  *Table Editor*. Ahí se ven las tablas (`worlds`, `profiles`, `notifications`...)
  y el JSON de cada mundo (`worlds.data`), que se actualiza mientras usás la app.
- **Correos de prueba (Mailpit):** <http://localhost:54324>.
- **Self-test:** agregá `?debug=selftest` a cualquier URL.
- **Probar contra la base real desde localhost:** en la consola del navegador,
  `localStorage.setItem('pp:db','remote')` y recargá. Para volver,
  `localStorage.removeItem('pp:db')`.
- **Empezar de cero:** `npx supabase db reset` borra todo y vuelve a cargar `supabase.sql`.
- **Apagar:** `npx supabase stop`.

Usuario de prueba que ya se usó en local: `ana@prueba.local` / `prueba1234`
(solo existe en tu Docker; `db reset` lo borra).

Ruido conocido en la consola, que ya existía antes de esta rama y no rompe nada:

- `404` en `tool_data`: la migración de los mundos viejos busca una tabla que
  `supabase.sql` no crea. Devuelve vacío y sigue.
- `Cannot read properties of null (reading 'querySelector')` al crear cuenta: sin
  confirmación por mail, el login entra solo y el cartel de "cuenta creada" llega
  cuando la pantalla de login ya se cerró.
