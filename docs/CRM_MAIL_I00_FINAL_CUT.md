# CGA Mail 2.0 — I00 FINAL CUT
**Tipo:** plan de implementación + brief de diseño + ledger  
**Fecha:** 2026-12-06 (Lima, UTC−5)  
**Base verificada:** `fa55c9906a9e2f4a1ed381cbe8754b037d7060fc`  
**Rama aislada:** `qa/crm-i00-final-cut-20261206`  
**Autoridad:** HANDOFF MASTER «04_HANDOFF_OPERATIVO_WEB_MASTER — CRM Mail — 2026-11-26», plan maestro 35 fases F00–F34 aprobado el 2026-12-05; continuidad autorizada por el titular: «Sigamos la recomendación» (2026-12-06).  
**ADN rector:** 16_ADN_Tecnico_Web v1.3 + método vigente v1.0; diseño de interfaz colaborador: 16.01 Diseño Web Aplicado v1.0.  
**Estado inicial:** A_EJECUTAR. No implica merge ni cierre de I00.

## 1. Objetivo

Completar el alcance autorizado I00-A…E en una sola línea coherente, sin duplicar lo ya publicado, sin tocar I01–I03, sin cambiar la identidad visual, sin crear entidades comerciales inexistentes y sin enviar correos reales durante QA.

## 2. Línea base contrastada

- `main` al iniciar: `fa55c9906a9e2f4a1ed381cbe8754b037d7060fc`.
- PR #53 integrado en `main` (selector inicial y compositor minimalista).
- PR #54 integrado en `main` (programación persistente, cancelación y reprogramación).
- Pages para el HEAD actual: run `47658094284`, SUCCESS.
- Supabase: programador habilitado, cron `cga-crm-scheduled-mail` activo, cola de programados vacía.
- Inventario observado al corte: 45 salientes, 22 entrantes, 15 objetos de archivos. No modificar ni purgar registros existentes.
- Bandeja actual: Recibidos, No leídos, Sin solicitud, Enviados, Programados y acceso al compositor/Borradores; aún no hay estados persistentes de destacado, archivado, papelera ni categorías.
- Las tablas de correo no tienen campos de estado de archivo/papelera/destacado; categorías de correo no existen.
- Selector actual: filtros/orden, deduplicación visual por hash y enlaces públicos reutilizables; aún no hay favoritos/recientes/tags persistentes ni preview PDF.
- Compositor actual: formato V1/V2, firmas, adjuntos/inline, borradores y envío programado. No se agrega CC/CCO en este corte porque no figura en UX-01–22 aprobado ni en el contrato actual del remitente.
- PR #40/#41/#42, #30, #27 y #16 permanecen abiertos/aislados y fuera del alcance. No rebasear, fusionar ni modificar esas ramas.

## 3. Brief de diseño y decisiones vinculantes

### I00-A — Sistema visual
- Usar exclusivamente tokens de `theme/theme.css` y reglas ya aprobadas.
- Paleta oficial: blanco `#D7D7D5`, negro `#161616`, cian `#09B3DC`, rosa `#E5007D`, amarillo `#F6DB0E`; acento UI aprobado `#F6C928`, foco claro `#806600`; en tema oscuro se conserva el acento cian definido en el tema.
- No mezclar acentos semánticos, no introducir colores nuevos, no convertir cada control en tarjeta/cuadrado, evitar bordes y divisores redundantes.
- Separación por espacio, jerarquía tipográfica, alineación, agrupación y estados; no por contenedores innecesarios.
- Mantener claro/oscuro, teclado, foco visible, ARIA y breakpoints existentes.

### I00-B — Selector universal
- Añadir vistas Favoritos y Recientes, etiquetas privadas de archivo, filtros por etiqueta, preview PDF local y acciones contextuales no destructivas.
- Persistir favoritos/etiquetas/último uso en Supabase privado por usuario; no localStorage, no caché compartida.
- Preview solo para PDF verificado (estado clean, SHA y tamaño exactos); URL Blob local revocada al cerrar.
- No permitir adjuntar archivos vencidos, archivados, duplicados por contenido o sin escaneo limpio.
- No borrar objetos físicos desde el selector.

### I00-C — Compositor
- Conservar el editor actual, V1/V2, firmas, adjuntos, imágenes inline, borrador y enlaces Share; no reconstruir un segundo motor.
- Incorporar clasificación privada obligatoria para nuevos correos. Categoría inicial «General», modificable antes del envío; el servidor valida el catálogo y la reserva idempotente incluye la clasificación.
- La clasificación es metadata interna; nunca se incorpora al cuerpo o destinatarios.
- Los envíos desde Solicitudes y desde Comunicaciones usan el mismo catálogo.
- No inferir asociaciones con clientes/proyectos/proveedores. No crear esas entidades: ADN 10/11/13/20/23 debe aportar sus fuentes canónicas antes de cualquier relación CRM.

### I00-D — Programación
- Reutilizar la cola/Edge/cron ya publicados.
- Preservar reserva idempotente, autenticación, nonce de un solo uso, cancelación/reprogramación solo mientras status=scheduled y estado uncertain sin reintento automático.
- La clasificación viaja dentro del payload programado y se valida al reservar el envío.
- QA de cola y entrega con proveedor simulado; nunca emitir correo real en tests.

### I00-E — Comunicaciones
- Navegación: Recibidos, No leídos, Destacados, Archivados, Enviados, Programados, Borradores, Pendientes y Papelera.
- «Pendientes» es vista de mensajes entrantes sin categoría; «Sin solicitud» sigue siendo un filtro distinto y se conserva.
- Categorías aprobadas: Clientes, Prospectos, Proyectos, Preventa, General, Proveedores, Alianzas, Administrativo, Personal, Publicidad y Alertas.
- «Papelera» es estado del mensaje, no una etiqueta comercial. El mensaje puede conservar su archivo previo al restaurarlo.
- Categorías como relación privada muchos-a-muchos, reclasificables; ninguna se expone al destinatario.
- Acciones individuales y masivas: leído/no leído (entrantes), destacado, archivar/desarchivar, enviar a papelera/restaurar, clasificar.
- Búsqueda combinable con cuenta, vista y categoría; servidor como autoridad; paginación estable.
- Retención aprobada: papelera restaurable durante 7 días y purga posterior auditada. La purga afecta únicamente el registro del mensaje; jamás elimina objetos de Storage, documentos de biblioteca, grants de Share ni reservas de envío. Excluir estados pending/uncertain y cualquier mensaje cuyo resultado de entrega no esté reconciliado.
- El historial del proveedor Resend no se altera ni se presenta como eliminado.

## 4. Alcance excluido

- I01 Biblioteca documental como producto independiente.
- I02 Centro de Control Share, analíticas y papelera documental.
- I03 barra de progreso/experiencia pública.
- Cambios de cuotas, dominios, DNS, proveedores, plan o servicios de terceros.
- Importación de historiales externos, creación de entidades comerciales, asociación automática de personas, CC/CCO, envío real de prueba y borrado de archivos físicos.
- No cambiar el contrato del Worker de Share ni los límites de suscripción/cuotas.

## 5. Plan de ejecución (TDD, rama aislada)

### Tarea 1 — Contrato de datos I00-E + preferencias del selector
**Archivos previstos:** `supabase/crm-mail-i00-final-cut.review.sql`, fixtures y tests SQL aislados, `docs/CRM_MAIL_I00_FINAL_CUT.md`.  
**Cambios:** estados de correo en tablas 1:1 separadas (archived/deleted/starred), catálogo de categorías, relaciones inbound/outbound, preferencias de archivos (favorite/tags/last_used_at), RLS y grants mínimos, índices, triggers para estados por defecto, auditoría de purga y función de purga limitada a mensajes con más de 7 días en papelera.  
**RED:** fixtures PostgreSQL prueban permisos, categorías inválidas, soft delete/restore, retención, exclusión de pending/uncertain, auditoría y preservación de objetos.  
**GREEN:** migración exacta supera pruebas en PostgreSQL aislado con rollback y sin conexión a producción.

### Tarea 2 — Reserva y envío con categorías
**Archivos previstos:** `supabase/functions/portfolio-crm-mail/delivery.mjs`, RPC review SQL, `supabase/functions/portfolio-crm-scheduled/index.ts`, tests Node.  
**Cambios:** validar 1–3 categorías permitidas; incluirlas en idempotencia; reservar categorías en la misma transacción; preservar overloads anteriores para rollback; programador pasa el mismo payload. Legacy sin categoría se normaliza a General solo para clientes antiguos, sin reescribir históricos.  
**RED:** categoría ausente/inválida/conflicto de categorías y retries.  
**GREEN:** entrega simulada y cola simulada sin fetch a Resend.

### Tarea 3 — Selector
**Archivos previstos:** `admin/document-service.js`, `admin/resource-picker.mjs`, `admin/mail-format-ui.js`, `admin/cv-library-ui.js`, `admin/index.html`, `admin/operability.css`.  
**Cambios:** favoritos, recientes, etiquetas, filtro por etiqueta, preview PDF con SHA verificado, controles contextuales, empty/loading/error states.  
**RED:** helpers y browser fixtures para tags inválidos, sesión cambiada, hash incorrecto, archivo vencido, URL revocada, duplicados.  
**GREEN:** tests Node/Chromium en 320/390/768/1180/1440 px y claro/oscuro.

### Tarea 4 — Bandeja y gestión de mensajes
**Archivos previstos:** `admin/panel.js`, módulo nuevo `admin/mailbox-state.js` si reduce complejidad, `admin/index.html`, `admin/operability.css`, tests de mailbox.  
**Cambios:** vistas, búsqueda, filtros combinados, categorías, lector, selección múltiple, acciones reversibles, estados y papelera; mantener vista móvil lista/detalle y escritorio lista/lector.  
**RED:** permisos, estados cruzados, selección parcial, paginación, concurrencia, restauración, expiración.  
**GREEN:** Chromium fixtures y contrato SQL; sin mutar datos reales.

### Tarea 5 — Compositor y Solicitudes
**Archivos previstos:** `admin/panel.js`, `admin/solicitudes.js`, `admin/mail-drafts.js`, `admin/mail-format-ui.js`, `admin/index.html`.  
**Cambios:** categoría obligatoria con General por defecto, edición antes del envío, persistencia en borrador y reserva, actualización de intentos programados; errores y estado incierto claros.  
**RED:** draft round-trip, categoría omitida/inválida, mismatch de actor, envío duplicado, schedule/reschedule/cancel.  
**GREEN:** suite Node/Chromium y worker mock.

### Tarea 6 — Auditoría visual, QA integral y handoff
**Archivos previstos:** workflow QA, pruebas, este documento y HANDOFF MASTER.  
**Cambios:** revisión visual/semántica, navegación por teclado, claro/oscuro, breakpoints, revisión de seguridad y rollback.  
**Criterios:** cero regresiones; tests completos; fuentes Edge iguales a main; Pages bytes verificados; inventario de mensajes/objetos sin variación salvo metadata explícita; cron sin ejecuciones de envío en QA; rollback documentado.  
**Salida:** PR listo para revisión humana. No fusionar ni publicar este incremento hasta revisión final; el build de I00 está autorizado, pero el self-review del autor no sustituye una segunda revisión independiente.

## 6. Interfaces compartidas / preflight

- Tarea 1 produce nombres/columnas de categorías y estados que consumen Tareas 2, 4 y 5.
- Tarea 1 produce `portfolio_crm_file_preferences` que consume Tarea 3.
- Tarea 2 produce `categories[]` en el payload que consumen Tareas 4 y 5; Tarea 5 no debe inventar otro formato.
- Tarea 4 y 5 comparten `portfolio_crm_mail_categories`; UI de Solicitudes y Comunicaciones usa el mismo helper/catálogo.
- Tarea 6 verifica el conjunto completo. No se detecta otra interfaz compartida.

## 7. Ledger

- `2026-12-06` — Reconciliación ejecutada: `main=fa55c9906a9e2f4a1ed381cbe8754b037d7060fc`; PR53/54 integrados; Pages run 47658094284 SUCCESS; cron activo y cola 0; 45 outbound/22 inbound/15 objetos; sin cambios de datos.  
- `Ruling:` categorías de correo son tags internos independientes de entidades CRM; «Papelera» y «Pendientes» son vistas/estados de sistema, no etiquetas de negocio. Motivo: las fuentes canónicas de clientes/proyectos/proveedores aún no existen; no se inventan asociaciones. Costo si es incorrecto: habría que migrar la navegación, no los mensajes ni sus cuerpos.
- `Ruling:` estado de bandeja en tablas 1:1 separadas y no en columnas editables de las tablas de contenido. Motivo: la documentación vigente de Supabase recomienda una tabla dedicada frente a privilegios por columna para la mayoría de casos; así no se amplía UPDATE sobre mensajes ni se toca el permiso existente de read_at. Costo si es incorrecto: consultas con join y mantenimiento de triggers/backfill; se cubre con tests y FK/cascade.
- `Ruling:` purga tras 7 días solo elimina filas de mensajes con estado final y registra tombstone mínimo; preserva archivos/objetos, Share y reservas. Motivo: retención aprobada UX-21 y seguridad de archivos/idempotencia. Costo si es incorrecto: retención mayor a la esperada de objetos huérfanos; se revisa en I01.
- `Ruling:` no incluir CC/CCO en I00; no está en UX-01–22 aprobado ni en contrato actual. Motivo: no expandir el contrato de envío sin requerimiento. Costo si es incorrecto: faltaría esa función hasta un incremento autorizado.
- `Status:` tareas 1–6 A_EJECUTAR.

- 2026-12-06 — Hardening del candidato PR55: tombstones mínimos y guard de INSERT para impedir reuso de UUID saliente y replay entrante por hash del ID proveedor; lock compartido con reservas; purga excluye referencias de conversación y conserva filas bloqueadas por FK, y no instala cron. RPC de mutación invoker pública delega en funciones privadas SECURITY DEFINER con comprobación de admin UID/email, search_path vacío y grants explícitos; tablas de estado/clasificación quedan solo lectura para authenticated. Revisión pendiente: contrato real del webhook para replay (no se activa cron), impacto sobre historial de Solicitudes y retención de referencias, concurrencia real, revisión independiente y activación separada. No se despliega.

## R01–R04 — Remediación de liberación (2026-12-06)
Candidato, no producción. R01: mantener fila canónica outbound como reserva permanente; purgar únicamente asunto/cuerpo de correos generales finales sin dependencias, conservar actor, dirección, proveedor, estado, fechas y UUID, retirar de vistas mediante purged_at. La dirección sigue siendo metadata personal de evidencia, no se promete eliminación integral. R02: excluir lead_id, reply_address, in_reply_to, enlaces a conversaciones y entrantes con adjuntos o links; retención protegida puede superar 7 días; política y concurrencia se revisan antes de activar cron. R03: snapshot inmutable de categorías de reserva (sin inferir históricos) y clasificación editable separada; retry original no cambia tras reclasificar. R04: webhook firmado reconoce retiro por RPC antes de proveedor y por error terminal de trigger/colisión; programador trata invalid_category como fallo definitivo. Migración antes de webhook/edges y activación separada; no merge ni deploy. R05–R08 pendientes.

## R05 — Concurrencia multi-sesión
Se unifica orden de bloqueo transaccional de RPC administrativas con reserva/purga: advisory lock antes de filas; clasificación revalida existencia después del lock. Se añaden 10 escenarios con procesos psql independientes, barrera observable pg_stat_activity (primero PgSleep, segundo espera advisory), timeout acotado y aserciones de resultado final: mismo UUID, intención distinta, clasificación simultánea, retry/reclasificación, trash/clasificación, restore/purga, purga/restore, replay/purga, purga/clasificación, purga/reserva. Sin proveedor ni datos reales; fixtures no equivalen a la totalidad de producción. Activación de purga sigue bloqueada. Riesgo residual: serialización global aumenta contención; R07 debe revisar latencia, FK reales y rutas de importación adjuntos. R06–R08 pendientes.

## R06 — Auditoría visual/funcional
R05 commit 5a12eadd QA 47721493596 SUCCESS, diez carreras verificadas en logs. R06 inspección del código y pruebas de la función loadMailbox real extraída sin modificar, servicio y selector reales con RPC/cola/borrador sintéticos; viewport real mediante iframe a 320/390/768/1180/1440, claro/oscuro. Reporta criterios no satisfechos sin confundirlos con un fallo del runner; NO-GO si hay hallazgos. Hallazgos estáticos: lector independiente escritorio/lista-detalle móvil ausente (details inline), filtros de búsqueda/cuenta visibles pero sin efecto en Borradores, estrella con aria-label glifo, selección persistente entre páginas sin límite UI de 100, reset de sesión no limpia filtros/selección/caché ni cierra diálogo clasificador. Clase CSS cgaMailboxCategoryPicker no coincide con cgaMailCategoryPicker emitida. Auditar resultados de navegador antes de disponer cierre. No cambios en código productivo, no despliegue ni datos reales. R07/R08 pendientes.

## R06-B — Remediación visual/funcional
R06 base c1763540: QA 47722357410 SUCCESS, 24 recorridos y 10 viewports; tres observaciones de UX incumplidas en todos los viewports. R06-B: lector separado en escritorio (container >=840 px), móvil lista/detalle con foco y retorno, mensaje como texto seguro y adjuntos verificados, estrella accesible, acciones en lector, filtros efectivos en borradores, selección máxima 100 y limpieza, reinicio por salida/cambio de actor y guard de generaciones, clase CSS de categorías corregida, estilo sin tarjetas adicionales y tokens existentes. Se amplía fixture source-exact y convierte observaciones en gate obligatorio. No cambios backend ni publicación. Pendiente resultado CI y revisión visual de capturas/aceptación autenticada; R07/R08 NO-GO.
