# Identidad visual de Invex

## Logotipo

El logotipo de Invex es un **wordmark tipográfico**: la palabra `INVEX`, sin isotipo, marco ni emblema independiente. Mantiene una lectura rápida en pantallas de almacén y en tamaños pequeños.

Los archivos vectoriales de marca están en `apps/invex/public/brand`. La interfaz usa el componente `apps/invex/components/invex-logo.tsx` para conservar nitidez y contraste sobre superficies claras y oscuras.

- La construcción principal usa `INV` en tinta y `EX` en azul corporativo.
- La aplicación usa una superficie blanca cuando el logotipo principal aparece sobre un fondo oscuro.
- Se escribe siempre en mayúsculas y se conserva la proporción original.
- El espacio libre alrededor debe ser, como mínimo, la altura de la letra `I` del wordmark.
- El tamaño compacto del encabezado no debe bajar de 19 px. En impresos, se prioriza una altura de mayúscula suficiente para una lectura clara.

No se agrega una figura al lado del nombre ni se separa la `X` como símbolo. No se aplican sombras, contornos, degradados o inclinaciones al logotipo.

## Tipografía

Invex usa la pila nativa del sistema, definida en `apps/invex/app/globals.css`:

`-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`

Esto conserva el aspecto nítido de cada plataforma y evita descargar fuentes en los teléfonos usados en almacén.

| Uso | Tratamiento |
| --- | --- |
| Wordmark | Trazados originales en mayúsculas; INV en tinta y EX en azul sobre fondos claros. |
| Títulos de página | 28–34 px, semibold, tracking ligeramente cerrado. |
| Encabezados de sección | 13–15 px, semibold. |
| Texto operativo | 12–14 px, regular, interlineado cómodo. |
| Etiquetas y metadatos | 10–11 px, medium; usar cifras tabulares en cantidades y fechas. |

## Paleta

Los componentes deben consumir los tokens existentes de `apps/invex/app/globals.css`; los hex son referencia de esos tokens, no valores para repetir en nuevos componentes.

| Token | Valor actual | Uso |
| --- | --- | --- |
| `canvas` | `#f5f7fb` | Fondo general de la aplicación. |
| `surface` | `#ffffff` | Tarjetas, diálogos y superficies principales. |
| `surface-soft` | `#eff1f7` | Fondos secundarios y estados neutros. |
| `ink` | `#0e1c2b` | Texto principal y `INV` en la variante clara. |
| `ink-muted` | `#626779` | Ayuda, etiquetas y texto secundario. |
| `line` | `#e2e6ef` | Bordes y divisores discretos. |
| `brand` | `#003bc1` | Acciones primarias y `EX` en la variante clara. |
| `brand-deep` | `#00319d` | Fondos de énfasis y paneles de autenticación. |
| `green` | `#19733d` | Confirmación y estados disponibles. |
| `amber` | `#935600` | Atención y existencias por revisar. |
| `red` | `#bd3347` | Errores y acciones destructivas. |

## Lenguaje de interfaz

La marca habla con claridad y calma. Los textos nombran la acción o el estado en palabras directas: “Confirmar entrada”, “Existencias actuales”, “Producto sin código de barra”. Evitar frases promocionales dentro de los flujos de almacén y mantener la misma terminología en computadora y teléfono.

## Aplicación

- Usar el wordmark completo en acceso, registro y páginas de administración.
- Usar el tamaño compacto en la barra superior y en páginas secundarias.
- Usar el logotipo principal sobre superficies claras. Sobre fondos oscuros, la interfaz añade una superficie blanca para conservar las tintas originales.
- Mantener contraste y espacio alrededor. El nombre no debe tocar botones, bordes o subtítulos.
- No convertir el wordmark en un botón con apariencia de insignia ni combinarlo con el nombre de KR POS.


## Instalación y enlaces

Los iconos de navegador, Apple y PWA mantienen INVEX completo en negro y azul sobre fondo blanco. La tarjeta de enlace usa la identidad visual de Invex. Los archivos están en [la carpeta de identidad](INVEX/identidad/README.md).
