# Manual de administración

## Administrador de plataforma de KR System

1. Abre [Invex](https://invex.krsystem-corp.com) e inicia sesión en el mismo acceso que usan las empresas, con la cuenta administradora propia de Invex.
2. En **Solicitudes de acceso**, selecciona una solicitud pendiente. Revisa la empresa, el responsable, el correo y el teléfono.
3. Elige **Aprobar** y pulsa **Aprobar acceso**. La empresa podrá iniciar sesión cuando la decisión se guarde.
4. Para rechazar o suspender una solicitud disponible, selecciona la opción correspondiente y escribe un motivo de 5 a 500 caracteres.
5. Si la solicitud ya fue revisada, actualiza la página. Si falla el guardado, comprueba el estado antes de repetir y comunica la hora al responsable técnico.

En **Empresas**, consulta las empresas registradas y sus datos de contacto. Usa la búsqueda y los filtros de estado para localizar cada ficha. Abre una empresa para revisar la información disponible y sus decisiones anteriores. El historial está disponible únicamente para administradores de plataforma. Los datos que no se solicitaron en registros anteriores pueden aparecer sin completar.

Desde la ficha de la empresa puedes editar sus datos de contacto, suspender su acceso, reactivarlo cuando corresponda o darla de baja. Indica el motivo solicitado antes de confirmar. La baja conserva los registros históricos y bloquea el acceso hasta que KR System apruebe una apelación. Revisa cuidadosamente la empresa seleccionada antes de confirmar.

La decisión se registra en la auditoría. El sistema intenta enviar un aviso por correo después de guardar la decisión. El acceso depende del estado guardado.

## Administrador de una empresa

En **Equipo**, crea o edita roles y usuarios de tu empresa. Asigna a cada persona una sucursal activa y un rol con los permisos necesarios.

- **Almacén:** consulta de existencias y gestión de salidas.
- **Compras, entradas y reportes:** registro de órdenes, confirmación de recepciones y consulta del historial.
- **Generación de códigos:** registro y gestión del catálogo, edición de productos, eliminación del catálogo activo y creación de etiquetas imprimibles.

Revisa los permisos antes de guardar. Los usuarios solo deben recibir los módulos que necesitan para su trabajo. La administración de una empresa no concede acceso a otras empresas ni al panel de plataforma.

## Revisión operativa

Comprueba que las entradas y salidas confirmadas correspondan a los documentos y productos correctos. Para diferencias, revisa cantidades, unidad base, equivalencias de códigos y sucursal antes de iniciar otro movimiento.

Las cuentas y empresas de Invex se administran de forma independiente. Un mismo correo usado en otra aplicación no concede acceso a Invex.

## Apelaciones de acceso

En el panel de plataforma abre **Apelaciones**. La vista **Pendientes** muestra la empresa, el correo, el tipo de solicitud y el motivo. Revisa la identidad y el historial antes de aprobar o rechazar. Escribe una respuesta de 5 a 500 caracteres. La decisión queda registrada y se envía un aviso al correo.

La aprobación de una empresa restaurada mantiene suspendidas las cuentas individuales que ya estaban bloqueadas. La aprobación de una cuenta individual solo procede si su empresa está activa. Consulta **Resueltas** para revisar decisiones anteriores.

## Acceso compartido por perfiles

En **Equipo y permisos**, configura un PIN único de cuatro números para la cuenta administradora de entrada y para cada operario. Puedes crear perfiles sin correo individual y asignarles un rol y una sucursal. Activa el acceso compartido desde la cuenta administradora que conservará el correo y la contraseña de entrada.

Al iniciar sesión con esa cuenta aparecen los perfiles. Cada persona selecciona su icono e introduce su PIN. **Cambiar perfil** bloquea la sesión actual. Los permisos y la sucursal se comprueban en el servidor. El administrador puede restablecer un PIN o desactivar el acceso compartido. Antes de desactivarlo, revisa que las cuentas que seguirán usando acceso individual tengan contraseña propia.

Los PIN tienen límite de intentos. Protege la contraseña de entrada y evita compartir los PIN personales.

En equipos compartidos, la pantalla vuelve a la selección de perfiles tras aproximadamente 15 minutos sin actividad. El navegador realiza ese bloqueo. Cada sesión de perfil tiene una duración máxima de ocho horas y después requiere el correo y la contraseña de entrada.

Al cambiar de perfil o cerrar sesión se invalidan las demás sesiones simultáneas de esa persona. Los intentos fallidos de PIN se limitan por perfil, empresa y dirección de conexión. Un acceso correcto conserva los fallos de otros perfiles.
