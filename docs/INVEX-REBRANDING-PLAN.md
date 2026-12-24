# Plan de identidad y experiencia de Invex

## Objetivo

Dar a Invex una identidad propia, reconocible y consistente en computadora y teléfono. La propuesta conserva el logotipo tipográfico INVEX y la independencia de cuentas y datos respecto de KR POS. La referencia visual es la claridad de las interfaces de Apple, con una identidad propia para la operación de almacén.

Este documento propone el rediseño. Su ejecución se organiza en fases y requiere revisar las pantallas resultantes antes de publicarlas.

## Dirección visual

- Logotipo tipográfico en mayúsculas, con INV en tinta y EX en azul. Usar la variante blanca sobre fondos oscuros. Conservar proporciones y espacio libre según la guía de marca.
- Tipografía nativa del dispositivo, títulos claros, texto operativo legible y cifras tabulares para cantidades y fechas.
- Partir de los colores existentes en `globals.css`. Azul para acciones principales, verde para confirmaciones, ámbar para atención y rojo para errores. Acompañar cada estado con texto o icono.
- Superficies claras, bordes discretos, espaciado consistente y sombras suaves en elementos elevados. Reservar el énfasis visual para acciones y estados importantes.
- Mantener una sola familia de botones, campos, tarjetas, tablas, avisos y diálogos. Documentar sus estados de foco, carga, error, éxito y deshabilitado.

## Fase 1 · Portada y acceso

La dirección principal conserva el acceso común para empresas y administración de KR System. Cada cuenta entra al área que le corresponde después de validar sus credenciales.

- Diseñar una portada de acceso con el logotipo, una explicación breve de inventario, compras y movimientos, y una acción principal para iniciar sesión.
- Incluir un enlace visible al registro de empresas y explicar la aprobación por KR System. Mostrar el estado de una solicitud cuando el flujo existente disponga de esa información.
- En escritorio, equilibrar presentación y formulario. En teléfono, mostrar primero el formulario y mantener la explicación secundaria compacta.
- Unificar el diseño de registro, verificación y aprobación pendiente. Mostrar errores junto al campo o formulario y conservar los datos no sensibles cuando sea posible.

**Entrega** · Prototipos de escritorio y teléfono y componentes de acceso reutilizables. Verificar acceso de ambos perfiles desde la misma dirección, navegación por teclado y lectura a 320 px de ancho.

## Fase 2 · Navegación y estructura interna

- Crear una cabecera con marca, empresa y sucursal actuales. Mostrar la cuenta y la acción de cerrar sesión de forma consistente.
- Organizar Almacén, Órdenes de compra, Entradas, Salidas, Códigos, Reportes y Equipo según los permisos existentes. Mantener separada la navegación de aprobaciones de KR System.
- En escritorio, evaluar una navegación lateral para módulos frecuentes. En teléfono, probar una barra de acceso a las tareas principales y un menú para las demás. Evitar ocultar la ubicación actual.
- Definir encabezados de página con título, contexto y una acción principal. Incorporar estados vacíos y de carga coherentes.

**Entrega** · Estructura compartida y recorrido de cada perfil. Comprobar que ningún enlace revele módulos sin autorización y conservar las validaciones del servidor.

## Fase 3 · Operación de almacén

- Priorizar existencias y búsqueda por nombre o código. Mostrar cantidades y sucursal con claridad.
- En recepción, facilitar el escaneo con teléfono o pistola, el ingreso de cantidades por caja y unidad y la revisión previa a confirmar. Hacer visible el momento en que la mercancía ingresa al almacén.
- En salidas, mostrar productos, cantidades y confirmación final. Mantener visibles los errores de existencias y el resultado de cada operación.
- En Códigos, destacar búsqueda, generación, vista previa e impresión de etiquetas pequeñas. En órdenes, mostrar datos de compra y factura adjunta con controles accesibles.
- Adaptar tablas a tarjetas o filas legibles en pantallas estrechas. Mantener controles táctiles cómodos y permitir usar el lector físico con el campo enfocado.

**Entrega** · Flujos completos de entrada, salida y etiqueta. Validar con dispositivos de prueba, cámara y lector físico, utilizando datos de prueba autorizados.

## Fase 4 · Reportes y administración

- Unificar filtros de días, semanas, meses, años y rango de fechas para el historial de órdenes de compra. Mostrar el periodo aplicado y una opción para restablecerlo.
- Dar a las solicitudes de acceso una lista clara, detalle de empresa y acciones de aprobar o rechazar con confirmación.
- Presentar roles y permisos con nombres comprensibles. Mantener la identidad de la empresa visible al administrar su equipo.

**Entrega** · Vistas consistentes de reportes, aprobaciones y equipo. Revisar accesibilidad, permisos y estados de error.

## Fase 5 · Validación y publicación

1. Revisar prototipos con tareas reales y ajustar jerarquía, textos y navegación.
2. Implementar por módulos usando los tokens compartidos. Comprobar contraste de texto y controles, foco visible, tamaños táctiles y ampliación del navegador.
3. Verificar en computadora y teléfono, con perfiles de empresa y administración. Usar un entorno de pruebas para movimientos de inventario.
4. Publicar por etapas con una versión anterior disponible para recuperación. Comprobar acceso y salud del servicio después de cada publicación.

## Alcance y límites

El rediseño preserva los datos, permisos y reglas de inventario existentes. Los cambios de estructura, campos o flujos que afecten operaciones requieren una revisión específica. Las facturas siguen sujetas al almacenamiento y compresión definidos para Invex.
