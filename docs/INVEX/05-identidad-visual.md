# Identidad visual

## Logotipo

El nombre se escribe INVEX en mayúsculas. La interfaz utiliza un logotipo tipográfico compacto, con INV en tinta y EX en el color de marca. En superficies oscuras puede usarse una variante clara.

- [Logotipo principal · SVG](identidad/invex-logotipo.svg) y [PNG transparente](identidad/invex-logotipo.png)
- [Logotipo inverso · SVG](identidad/invex-logotipo-inverso.svg) y [PNG transparente](identidad/invex-logotipo-inverso.png)
- [Logotipo original conservado · PNG](identidad/invex-logotipo-original.png)
- [Componente del logotipo de la aplicación](../../apps/invex/components/invex-logo.tsx)
- [Guía de marca](../INVEX-BRAND-GUIDELINES.md)

Mantén la proporción del logotipo, deja espacio libre a su alrededor y comprueba el contraste. Evita deformaciones, sombras y contornos.

## Color y tipografía

La aplicación utiliza la tipografía nativa del sistema. El color principal actual es violeta `#433ddd`. Los colores de superficies, texto y estados se definen en [la hoja de estilos](../../apps/invex/app/globals.css).

## Iconos

Los iconos de instalación y de vista previa del enlace se adaptan a los tamaños que solicitan los dispositivos. Consulta los archivos de marca de esta carpeta y su correspondencia con los recursos públicos de la aplicación. Los sistemas operativos y servicios de mensajería pueden conservar temporalmente versiones anteriores en caché.

Para instalación y enlaces compartidos, la carpeta [identidad](identidad/README.md) incluye iconos de navegador, Apple y PWA, además de la imagen de vista previa. El icono mantiene el nombre INVEX sobre el fondo de marca.

El icono de instalación utiliza la V tipográfica del logotipo, centrada sobre
un fondo violeta de sangrado completo. El logotipo INVEX completo se mantiene
en la interfaz. El manifiesto publica archivos nuevos para evitar reutilizar
miniaturas anteriores. Si un acceso instalado mantiene el icono antiguo, puede
ser necesario quitarlo y volver a instalar la aplicación.
