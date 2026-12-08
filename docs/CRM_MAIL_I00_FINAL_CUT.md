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
- Compositor en línea base: formato V1/V2, firmas, adjuntos/inline, borradores y envío programado. CC/CCO todavía no implementados; el PLAN MASTER aprobado los exige en I00-C. Véase reconciliación de alcance al final del ledger.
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
- CGM-20 (P1): incorporar CC/CCO desplegables y destinatarios múltiples conforme al alcance aprobado, sin expandir cuotas, sin revelar CCO y sin omitir validaciones del servidor. A_EJECUTAR; contrato y gates definidos en la reconciliación de alcance.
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
- Importación de historiales externos, creación de entidades comerciales, asociación automática de personas, envío real de prueba y borrado de archivos físicos. CC/CCO no es una exclusión vigente: permanece pendiente en I00-C.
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
- `Ruling histórico, SUPERADO por reconciliación de alcance:` no incluir CC/CCO en I00; no está en UX-01–22 aprobado ni en contrato actual. Motivo original: no expandir el contrato de envío sin requerimiento. Costo si es incorrecto: faltaría esa función hasta un incremento autorizado. Esta exclusión queda sin efecto para I00-C por evidencia explícita del PLAN MASTER aprobado; no se afirma implementación.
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

## R06-B — Reconciliación de alcance CGM-20 (2026-12-06 PET)

**Decisión:** CGM-20 (CC/CCO y destinatarios múltiples, P1 del backlog) permanece en I00-C; I00-C es P0 como componente. No se difiere a I01–I03 ni se declara completado. El titular autorizó reconciliar («Hazlo») tras la recuperación de la aprobación existente. La exclusión histórica se conserva arriba como antecedente, no como decisión vigente.

**Autoridad:** [HANDOFF MASTER existente](https://docs.google.com/document/d/1POnXY3Snt5bgGuw15JzmQ6RSrso1Z5MQYw7vCKZo2qo/edit), CGM-20 y 28/11/2026 (diseño funcional aprobado, subfase 04 adjuntos/inline/CC/CCO); PLAN MASTER aprobado 05/12/2026, sección 04 I00-C «Incorporar CC y CCO desplegables»; continuidad 06/12 «Sigamos la recomendación» al bloque I00 que incluye CC/CCO. No se halló autorización de diferimiento en LOG_DECISIONES/CHANGELOG revisados por términos relevantes. No se modifican ADN ni estos registros generales.

**Evidencia del gap en el candidato de código d2a2835f2ea833141dc1f473bda27ea735f9782d:** delivery.mjs valida un recipient string, reserva por RPC y entrega to:[reserve.data.recipient], sin cc/bcc; el programador reutiliza deliverMail y guarda payload sin cc/bcc; solicitudes.js fija destinatario de la solicitud y construye payload sin listas; mail-drafts.js valida y persiste payload; SQL review mantiene overloads de reserva y bandeja outbound con un destinatario. No basta añadir dos inputs.

**A_EJECUTAR (mismo PR55, rama aislada, antes del cierre I00 y del ensayo definitivo R07):**
1. Definir contrato aditivo de destinatarios, con compatibilidad legacy de recipient, listas normalizadas/deduplicadas, límites conservadores y validación de consentimiento, destinatario vinculado a solicitud y bloqueo de contacto. No ampliar la autoridad de acceso ni cuotas; comprobar contrato efectivo del proveedor antes de habilitar.
2. UI: Para, CC y CCO desplegables, etiquetas accesibles, preview/confirmación explícita de todos los destinatarios; preservación al guardar/recuperar borrador, responder y programar. No arrastrar CCO a responder/reply-all ni divulgarlo en UI de terceros; no alterar paleta, editor ni flujo de adjuntos. Reutilizar lógica en Solicitudes y Comunicaciones según contrato.
3. Backend: reserva transaccional con snapshot inmutable de todos los destinatarios, idempotencia sensible al cambio de intención, cuota por destinatario, permisos mínimos, compatibilidad de overloads e historial legacy; política de retención de metadata CCO explícita. Programador preserva exactamente el mismo payload y condiciones de cancelación/reprogramación. Proveedor simulado hasta gate autorizado; no envío real.
4. QA RED/GREEN: listas inválidas, duplicados entre campos, límites, intentos concurrentes, cambios de destinatarios con mismo UUID, retry/uncertain, roles, solicitudes, borrador, cola, payload to/cc/bcc al mock y ausencia de CCO en cabeceras/datos visibles a otros, restauración de legacy y rollback. Capturas reales de fixtures sintéticos de compositor/bandeja en 320/390/768/1180/1440 claro/oscuro; inspección humana/visual separada de PASS automatizado. Verificar P0/P1 restantes contra PLAN MASTER; organización documental integral I01 no equivale a vistas/filtros/organización básica I00-B.
5. Cierre: CI exacto del nuevo candidato, trazabilidad y HANDOFF MASTER, luego R07 migración/rollback aislados y R08 independiente. No certificar aprobación visual ni sesión autenticada por mocks.

**QA histórico verificado:** run 47722722945, job 146313865674, SUCCESS en SHA d2a2835f2ea833141dc1f473bda27ea735f9782d, 10 configuraciones, siete observaciones satisfechas cada una. No artefactos visuales de ese run. La modificación presente es documental, no implementa CGM-20 ni cambia el código evaluado. R06-B funcional histórico verificado; aceptación integral abierta. **NO-GO** para producción, no merge, no deploy, no DDL productivo ni activación de purga.


## R07 — Reversión compatible (preflight, no autorización de producción)
La reversión de aplicación a la base `fa55c9906a9e2f4a1ed381cbe8754b037d7060fc` no es equivalente a revertir el DDL. Conservar las tablas aditivas, historial de reservas y tombstones; **no ejecutar DROP ni restaurar una copia antigua sobre datos nuevos**. El validador anterior rechaza V2 y omite categorías V1; el dispatcher anterior rechaza el sentinel multi-v1 y podría finalizar un trabajo como fallido. No volver a activar esa versión con trabajos nuevos pendientes. El lector anterior no interpreta estados de bandeja, clasificación ni destinatarios adicionales.

Control previo de solo lectura: `supabase/crm-mail-i00-rollback-preflight.sql`, exclusivamente cuando el esquema I00 existe. Bloqueos por borradores incompatibles, cola activa/incierta, reservas pendientes/inciertas, historial multi, estado de bandeja, clasificación, preferencias y tombstones, más programador no pausado. Cero bloqueos no autoriza por sí solo una reversión. Antes de cualquier reversión real: impedir nuevos envíos/ediciones en clientes y Edge, pausar dispatcher/control, comprobar que no hay claims en vuelo, preservar datos y confirmar inventario, versión y hashes. Si existen bloqueos, mantener backend/schema compatible y usar una corrección hacia adelante o modo mantenimiento; no truncar categorías, CCO ni cola para forzar un rollback. Nunca reenviar estados uncertain automáticamente. Sin activar purga. Restaurar versión anterior solo si se demuestra compatibilidad integral y se obtiene gate R08/R09. Pruebas aisladas nuevas: checkout exacto de la base, lector V1/V2, rechazo de queue sentinel sin tocar DB/proveedor, RPC claim con control OFF y gate sobre borrador/cola sintéticos. Pendiente CI exacto y revisión independiente.


### R07 — Extensión de equivalencia de dependencias
Fixture aislado `tests/r07-preflight-dependencies.sql`: cinco triggers vigentes (archivo, referencia CV, escritura directa, alcance y puntero de solicitud), siete definiciones de función (incluye las dos RPC scheduler de catálogo), ACL de funciones y tabla privada de cleanup; no dispatcher, secretos, red ni filas reales. Se añade grafo sintético solicitud→CV→biblioteca, mail/inbound/reply/adjunto, expiración y tombstone de archivo, control de cola desactivado. Comparar snapshots antes/después y probar guardas de retención, referencia, propietario y RLS. Las extensiones reales y Storage siguen fuera del fixture: no declarar equivalencia integral. 


### R07 — Reaplicación con datos posteriores a la migración
El ensayo aislado incluye una segunda ejecución de ambos SQL candidatos después de sembrar datos I00 sintéticos: reserva múltiple aceptada, clasificación, estrella/archivo, preferencias de biblioteca, borrador V2 y cola multi-v1. Compara snapshots completos de las tablas anteriores y nuevas (incluyendo snapshots privados), y vuelve a verificar guardas del grafo CV. No se activa el programador, no se envía, no se ejecuta en producción. Reaplicar no equivale a rollback; es un control de recuperación de despliegue parcial. CI exacto pendiente.


### I00-B — Cierre de brechas del selector (lista/cuadrícula y etiquetas contextuales)
Se reutiliza el catálogo y preferencias privadas existentes. Toggle Lista/Cuadrícula con selección/filtros preservados; edición contextual de hasta ocho etiquetas con normalización y validación compartidas, guardado por document-service.setTags y filtro inmediato. Sin nuevas tablas, datos, permisos, iconografía o paleta; cuadrícula responsive sin descargar automáticamente documentos. QA browser real del selector con biblioteca mock, selección, etiqueta inválida, guardado y filtrado, regreso a lista, temas claro/oscuro. No equivale a QA de Storage real ni cierre integral de I00. CI exacto pendiente.


### I00-E — Hilos explícitos (primer incremento de conversaciones)
RPC de solo lectura `cga_mailbox_thread`, SECURITY INVOKER, autorización administrador UID/email, RLS efectiva, sin tablas nuevas ni deducción por asunto/contacto/lead; recorre únicamente `inbound.outbound_id` y `mail.in_reply_to`, deduplica ciclos, excluye papelera, purgados y salientes no aceptados, devuelve hasta 50 (máximo 100) previews de 500 caracteres y total real, sin CC/CCO. El lector abre/cierra a demanda, con texto seguro y guard de sesión, sin modificar bandeja, reserva o envío. Pruebas SQL negativas y de grafo, fixture navegador. Alcance parcial: no agrupa la lista de bandeja ni ofrece navegación/paginación de todo el hilo; no inventa vínculos para respuestas sin referencias. Etiquetas personalizadas de correo permanecen pendientes e independientes del catálogo inmutable de intención. QA exacto y R07/R08 pendientes; no producción.


### I00-E — Agrupación opcional de bandeja
QA previo 185ad5ec run 47737831711 SUCCESS. La vista Mensajes/Conversaciones usa `cga_mailbox_list_grouped` con filtros canónicos compartidos por wrapper legacy, grafo tipado compartido con lector, agrupación previa a paginación, conteos de coincidencias/no leídos, clave determinista de componente. Papelera, borradores y programados permanecen individuales; salientes no aceptados no enlazan y conservan fila singleton. Cada grupo abre su propia lista de coincidencias paginada con acciones individuales, sin acciones masivas implícitas; volver restaura página de grupo. No persistencia de modo entre sesiones ni nuevas tablas. SQL y navegador sintéticos ampliados; QA exacto y rendimiento con carga representativa pendientes. No producción ni cierre R07/R08.


### I00-E — Etiquetas personales de correo
QA agrupación 79f9628a run 47739327218 SUCCESS. Etiquetas privadas por usuario y mensaje, 8 máximo, 32 caracteres por etiqueta, sin duplicados case-insensitive, validación reutilizada, tablas con FK y RLS de propietario aprobado, mutaciones únicamente RPC autorizada serializada con papelera/purga. Catálogo derivado de etiquetas usadas y filtro servidor combinado con categorías/cuentas/búsqueda/hilos, sin cambiar forma legacy ni intención de envío. Editor individual permite añadir, modificar y retirar todas las etiquetas; no edita papelera, conserva durante restauración; purga autorizada elimina metadata personal, nunca objetos o reservas. Borradores/programados fuera de etiquetas de mensajes persistidos. Tests SQL/JS/navegador, snapshot R07 y gate rollback ampliados. Sin despliegue; QA y rendimiento pendientes.


### I00-E — Configuración general y atajos
QA etiquetas 163502dc run 47849125229 SUCCESS. Se amplía Configuración rápida existente sin panel duplicado: filas por página (20/30/50), vista inicial Mensajes/Conversaciones, atajos voluntarios (C redactar, / buscar, R actualizar), defaults 30/Mensajes/atajos OFF. Preferencias UI persistidas por propietario administrador aprobado con RLS y RPC invoker; no configuran envío, proveedor, retención ni permisos. Guardas de sesión/foco, campos editables, teclas modificadoras, composición IME, diálogos y compositor; Escape existente. Restablecer prepara defaults y requiere guardar. Tests SQL/JS/navegador, snapshot R07 y gate de rollback ampliados. No se certifica catálogo exhaustivo de atajos ni aceptación productiva. QA exacto pendiente.


## 8. Auditoría consolidada I00 — 08/12/2026 PET

Autoridad: PLAN MASTER aprobado 05/12, matriz F03–F13 del HANDOFF 06/12 y decisiones titular UX-24.01/02 del 29/11. Se conserva el historial. Corte funcional exacto `9f32385f4b7c3030fe499f9100ea08335f0017d8`, PR #55 DRAFT, no merge. CI [47911742418](https://github.com/christiangarleo/portafolio/actions/runs/47911742418): integrated 146950765129 y rollback-legacy 146950764776 SUCCESS; 10×63 R06 + 10×16 CGM20 = 790 comprobaciones de navegador y 70 observaciones (no sumar como pruebas independientes); Node, selector, SQL personal tags/preferencias, scheduler y R07 preliminar PASS. Artefacto 16101462643 SHA256 0c9914f5c2163180abebfae020daf081122383f10a0c29a9b12d606d777c0df8 localizado, no inspeccionado visualmente en este corte. No extrapolar a sesión productiva. V = verificado en fixture, P = parcial, A = pendiente comprobado, NV = evidencia insuficiente. No porcentaje artificial de completitud.

| Bloque | V (alcance probado aislado) | P / A / NV y salida requerida |
|---|---|---|
| I00-A F03–04 | Temas y cinco anchos, lector, jerarquía de filas, foco/ARIA de controles auditados | P unificación transversal iconos, tipografía, botones, estados, popups, notificaciones y CSS; NV auditoría accesibilidad global y captura exacta actual. Revisar todas las escenas de CRM (incl. Solicitudes y configuración), sin paleta nueva. |
| I00-B F05–08 | Selector lista/cuadrícula, selección y preferencias, tags contextuales del selector, búsqueda/filtros/orden, PDF clean/SHA, catálogo mock | A galería de imágenes no expone edición/filtrado contextual de etiquetas (mail-format-ui.js 251–259); NV exclusión de artefactos QA por identidad exacta (resource-picker.mjs no distingue QA; no filtrar por nombre ni eliminar reales). P carga PC, imágenes y preview, enlaces externos/CGA, drag/drop y formatos existen en código (mail-format-ui.js 143–165, 247–262); falta matriz QA de rutas con archivos reales sintéticos/scan, formatos y rechazo. No mover a I01. |
| I00-C F09 | Clasificación, borrador V2, CC/CCO candidato, reserva inmutable y cuotas, compositor/selector mock | A UX-24.01 ancho libre + arrastre y restaurar tamaño original: mail-format-ui.js 263–265 conserva presets 120/240/440/640; validar alineación y proporción, persistencia firma/borrador, V2/CID (mail-format.js admite 24–800). A UX-24.02 paleta sin «Automático» / «Sin color» (línea 135); quitar solo color correspondiente, selección y escritura posterior, persistencia y HTML. P resto simplificación/controles editor, combinaciones adjuntos/inline/firmas/enlaces. NV proveedor real; conflicto extras general vs consentimiento/decisión laboral (SQL líneas 842–843 vs crm-mail-independent.review.sql); retención CCO no resuelta (línea 737 excluye snapshots de purga). Conservar flag OFF y no modificar política por inferencia. |
| I00-D F10 | Programación, zona IANA y presets, cancelar/reprogramar, recuperar, enviar ahora al siguiente ciclo, CAS, carreras y cola versionada en fixture | P historial operativo completo, zona elegida por diálogo (no persistida), V1 rico no recuperable sin pérdida: permanece programado; NV ejecución real cron/Edge/proveedor. No reintentar uncertain. |
| I00-E F11–13 | Nueve vistas, búsqueda/filtros, acciones individuales/masivas, clasificar, Reenviar texto/adjuntos, hilos tipados, agrupación y paginación, etiquetas privadas, configuración 20/30/50 y vista inicial, atajos C / R opt-in y Escape | P reenvío no conserva HTML original, previews 500 caracteres/50 relacionados por consulta; gestión individual de etiquetas y catálogo derivado, sin catálogo vacío ni gestión masiva; atajos iniciales no exhaustivos. NV rendimiento con hilos largos (CTE reach por semilla líneas 440–451), sesión real, entrega/adjuntos/respuesta E2E; purga desactivada y CCO pendiente. No confundir contrato de retención con eliminación efectiva. |

R07: PASS preliminar PG17.12 catalog-shaped, fallo atómico inyectado, conservación baseline, grafo/guardas CV, gate rollback con cola pausada y reapply preservando estado (incluye preferencias nuevas). Falta equivalencia real Storage/Auth/cron/Edge y prueba operativa rollback sin pérdida; R08 independiente pendiente. R09 NO-GO.

Orden de remediación propuesto dentro del alcance autorizado: (1) UX-24.01/02 por prioridad explícita 29/11; (2) I00-B galería/etiquetas, flujo de archivos y enlaces con fixtures seguros, exclusión QA solo por evidencia identificada; (3) I00-A revisión transversal/capturas/teclado y accesibilidad; (4) benchmark sintético agrupación e historial I00-D, reconciliar reglas CCO con fuentes autorizadas sin activar flag/purga; (5) R07 definitivo y R08 independiente. No se amplía I00 a Biblioteca/Share/I03. Si un criterio no puede verificarse sin entorno autorizado o proveedor real, mantener NV/NO-GO; no exigir al titular tareas manuales ni sustituir evidencia por simulación. Este asiento es exclusivamente documental, no altera código ejecutable, datos ni producción.


### Remediación UX-24.01/02 — editor compartido

Autoridad: decisiones titular 29/11 y matriz consolidada sección 8. Se incorpora ancho numérico entero 24–800 px (límite V2 existente), control de esquina inferior derecha con puntero mouse/touch y flechas de teclado, presets conservados, tamaño original limitado al contrato, proporción natural mediante height:auto, alineación izquierda/centro/derecha y quitar. Aplica a imágenes privadas autorizadas de compositor y firma; el separador CGA fijo conserva sus dimensiones aprobadas. El control queda fuera del DOM serializado, no altera manifiestos, CID, límites de archivo o renderer/Edge. La paleta incluye Automático/Sin color; usa marcadores editor-only para restablecer únicamente la propiedad de texto/fondo de selección o escritura posterior, omite marcadores y carácter de posicionamiento del V2 canónico; los colores explícitos restantes, negrita/cursiva y enlaces se preservan. Fondo visual restablecido con token de superficie para cubrir resaltado heredado; sin color explícito en el contenido enviado. Se versionan imports y estilos, se amplían fixtures de ambos modos para tamaño/alineación/teclado, eventos sintéticos de puntero, proporción, límites, reapertura, selección parcial, escritura posterior y roundtrip. QA exacto pendiente; no se acredita todavía interacción física touch, historial undo/redo integral ni recepción Gmail. No modifica producción, fuentes ADN, retención ni contrato de envío.


### I00-B — Organización de imágenes en selector compartido

VERIFICADO UX-24: SHA 61a56cd520affe27656f5694ab95111d4a7ba96b, run 48093843285 SUCCESS integrated 147574470235 y rollback-legacy 147574469461, incl. SQL/R07 preliminar; 20 reportes de navegador, 1070 comprobaciones en logs. Fixtures de editor compartido verifican redimensionamiento y reset de colores, no hardware táctil ni recepción real.

EJECUTADO: galería existente en admin/mail-format-ui.js con vistas Todas/Favoritos/Recientes y Lista/Cuadrícula, búsqueda, orden y filtro de etiquetas del mismo catálogo por propietario. Edición contextual usa normalizeFileTags y document-service.setTags; favorito y reciente reutilizan RPC/acceso existente, sin tabla nueva ni nueva copia física. Preferencias se recargan al reabrir; si falla lectura, no se ofrecen mutaciones y se mantiene inserción básica segura. Las etiquetas se editan como metadata, no como categorías comerciales ni contenido de mensaje. Imágenes archivadas/vencidas se excluyen con visibleResources; no se visualiza ni inserta desde galería la cuarentena/no clean o hash discordante. Previews limitadas según la regla existente (cuatro primeras pequeñas, resto bajo demanda), reutilizan preview verificado y caché de sesión; guardas de generación/diálogo impiden inserción tardía tras cerrar/reabrir, y último uso se actualiza después de inserción. No se amplían formatos, cuotas, permisos ni acceso Storage. Tests fixture de compositor y firma con PNG sintético realmente decodificado, lista/grid, tabs, tags inválidos y guardado, recarga, fallo lectura, cuarentena/archivado/vencido e inserción conservando borrador; QA exacto pendiente. La galería de imágenes sigue limitada a catálogo reutilizable existente (100 filas, preferencias hasta 500); no afirmar paginación universal ni exclusión QA por identidad, ni Storage real. Pendiente QA integral de archivos, enlaces, drag/drop y demás matriz I00. R09 NO-GO; sin producción.


### I00-B/C — QA de archivos y enlaces, guardas de integridad

VERIFICADO galería: SHA aa220c6dd4fc5831edbf1ad483005fca6697c274, run 48105317629, integrated 147615351184 y rollback-legacy 147615350721 SUCCESS, 20 reportes de navegador / 1310 comprobaciones; SQL y R07 preliminar PASS. No aceptación productiva.

EJECUTADO: revisión de rutas reales de carga, selector, preview, manifiesto, entrega/cola y Share. Se detectó que delivery no volvía a consultar library_archived; se corrige antes de reserva/cola, en filesPayload y en inserción de imagen. Se mantienen las restricciones existentes de temporales, clean y scan SHA, no se cambian cuotas o permisos. Preview de imagen vuelve a comprobar metadata del propietario incluso si tiene Blob en caché. Guardas de generación/conexión impiden anexar resultados de carga a borrador sustituido y de Share a selector cerrado/reabierto; no revierten un grant ya emitido, ni se prometen rollback externo. Rechazo de adjunto con mismo ID. No se eliminan objetos.

QA extendido: real document-service con adaptadores aislados, firmas de bytes de 11 extensiones (PDF/PNG/JPG/JPEG/WEBP/GIF/TXT/ZIP/DOCX/XLSX/PPTX), límites, SHA, ruta owner, cuarentena, caché y sesión obsoleta; delivery con manifiesto y casos clean/archived/temporary/pending/hash/otro propietario/bytes alterados, antes de cola/reserva. Navegador fixture: File/DataTransfer para selección local/arrastre a barra, cuarentena y archivo inválido, manifiesto real y CID, imagen cargada en cuarentena e inserción al pasar scan simulado, reapertura de borrador, HTTPS inválido, reutilización exclusivamente pública, cancelación de configuración Share y generación sintética con consentimiento. No emitir enlaces reales ni enviar correos. Cambios versionados con caché invalidada. NO_VERIFICADO resultado del nuevo CI, archivo Office completo (firmas de contenedor no equivalen a validación OOXML), escaneo antivirus real, Storage, entrega, drag físico y todas las rutas de arrastre de imagen. No clasificar artefactos QA por nombre; exclusión por identidad aún pendiente de evidencia. Después del gate, ampliar cobertura faltante y auditoría visual transversal; rendimiento, retención/consentimiento CCO, R07 definitivo/R08 independiente siguen abiertos. R09 NO-GO.


### I00-A — Primera auditoría visual transversal con evidencia

VERIFICADO integridad archivos/enlaces SHA ab060f6105c3ef304855522be0a977b48df58d40, run 48111140246 SUCCESS integrated 147636170115 y rollback-legacy 147636169291, 20 reportes y 1450 comprobaciones de navegador; SQL/R07 preliminar PASS. Descargado artefacto 16190848504, SHA256 79e38585e5c41ca6f0de6ecdf268c096263a28e0d7701bc78794e12610791f7c coincide con GitHub, manifest SHA exacto, 30 PNG de lista/lector/compositor en 320/390/768/1180/1440 claro/oscuro. Inspección visual mediante planchas de contacto de los 30 PNG: lectura separada móvil, doble panel escritorio, paleta conservada, compositor flotante; hallazgo filtros apilados a ancho completo aun en escritorio, demasiada altura y campos con relieve. No equivale a inspección exhaustiva al pixel, prueba WCAG completa o sesión real.

EJECUTADO: CSS de filtros flex responsivos con selects de ancho acotado en escritorio, búsqueda flexible, altura táctil 44px en móvil y sin sombras de campo; foco visible en controles de Comunicaciones, Solicitudes y preferencias. Ajuste de formulario de preferencias existente, etiquetas y checkboxes legibles; configuración rápida acotada a viewport con scroll interno. No nueva paleta, no cambio de lógica, iconografía ni estado. Tests R06 añaden filtros en límites, controles etiquetados, alineación desktop, tamaños en pantallas pequeñas, captura de preferencias (40 PNG previstos con el mismo runner). QA exacto nuevo pendiente. No afirmar revisión visual de Solicitudes, galería, firma, selector o notificaciones: faltan capturas específicas y auditoría transversal adicional, incluyendo iconografía. I00-B aún no acredita exclusión QA por identidad exacta, arrastre físico ni AV/Storage real. Siguiente: validar CI, inspeccionar nuevo artefacto, extender escenas pendientes, benchmark, historial, retención/consentimiento CCO, R07 definitivo/R08. R09 NO-GO. No producción ni ADN modificado.


### I00-A — Corrección del gate de configuración rápida

VERIFICADO: run 48121780374 para ac5aeadb8b93d56e79308066a66fd1a2a19e950b, rollback-legacy 147674017707 SUCCESS; integrated 147674018325 FAILURE únicamente en captura settings 320 dark (settings capture visible). Node, biblioteca, selector, scheduler, categorías, R06 y contrato SQL PASS; compositor test 320 dark PASS y tres capturas previas generadas; upload de artefacto y R07 omitidos. No existe nuevo artefacto completo de este run. La aserción combinaba montaje y geometría, por lo que no permite confirmar causa única. Hipótesis: 100vw incluye scrollbar y el fixture colocaba aside dentro de main, distinto al HTML productivo. EJECUTADO: ancho/max-width relativo al containing viewport (100% menos márgenes), max-height relativo y scroll interno; versión CSS actualizada. Fixture replica ubicación del aside después de main, cierre y host de firma; espera dos frames antes de medir y comprueba montaje, dimensiones positivas y límites reales clientWidth/clientHeight; informa coordenadas y estilos ante fallo. No se relaja el criterio ni se atribuye PASS antes de nuevo QA. Sin cambios en lógica, permisos o datos. Próximo gate: nuevo CI y capturas; luego Solicitudes, firmas, selectores, notificaciones e iconografía. R09 NO-GO.


### I00-A — Gate de configuración aprobado y ampliación de auditoría

VERIFICADO: SHA f93b84c514432273e17a53e361c7706b183e682f, run 48124244066 integrated 147682821798 y rollback-legacy 147682822297 SUCCESS todos los pasos; 20 reportes y 1450 comprobaciones navegador, contrato SQL y R07 preliminar PASS. Artefacto 16196287405 descargado, SHA256 250647f7070ed85bf2dce0af875eaca284a87842cedea02472957241935671ff verificado; manifest exacto 40 PNG, 4 escenas × 5 anchos × 2 temas. Inspección de 20 PNG lista/configuración mediante planchas: filtros ya comparten fila en escritorio, panel configuración dentro de viewport, lectura cómoda en escritorio/móvil; a 320 px los filtros aún ocupan varias filas (no ocultarlos sin validar nueva interacción). Hallazgo: encabezado y glifo de cierre de configuración del fixture muestran mojibake; producción no afectada (fixture HTML carecía meta charset). No se inspeccionaron individualmente las otras 20 capturas en este corte.

EJECUTADO (solo pruebas y documentación): tests/i00-visual-scenes.mjs y harness con sección Solicitudes extraída de admin/index.html, función notice extraída de panel.js sin importar cliente real, módulos createLeadCRM/createSignatureManager/attachMailFormat reales y catálogo SVG local. Agrega siete escenas: lista y detalle Solicitudes, firma, selector adjuntos, galería, enlaces, notificación de error. Datos 100% sintéticos, sin mutaciones, emisión de enlaces, correo ni credenciales. Aserciones de dimensiones, foco, etiquetas, icono local y overflow según escena; UTF-8 declarado en HTML de fixture y comprobación de texto exacto. Capturas previstas 110 (11 escenas × 10 combinaciones), QA pendiente. No se afirma accesibilidad WCAG completa ni aprobación estética; no se cambia CSS/runtime funcional en este incremento. Próximo: comprobar nueva matriz, inspeccionar artefacto y remediar iconografía/jerarquía/controles con evidencia, evitar duplicar catálogo; revisar riesgo de guardado de preferencias al reabrir durante escritura. R09 NO-GO, sin producción.


### I00-A — Segunda intervención visual basada en evidencia

VERIFICADO: SHA afedbc25a7c0378a2a766d55618f002d505bec8a, run 48125602713 integrated 147687624419 y rollback-legacy 147687623839 SUCCESS; 20 reportes / 1450 comprobaciones de navegador registradas, SQL y R07 preliminar PASS. Artefacto 16196693034 SHA256 ae62162a4eb674786dbfd1df2989cc20aabd384fa76fd8e02bc262c21eb3f87c coincide, manifest SHA exacto, 110 capturas con report.status pass. Inspección mediante planchas de 70 PNG nuevas (Solicitudes lista/detalle, gestor firmas, selector adjuntos, galería, enlace, notificación; cinco anchos y dos temas). Hallazgos: superficies anidadas y marco/sombra de selección en Solicitudes, acciones secundarias de firma con demasiado peso, filtros de adjuntos altos en móvil, grid auto-fit de galería expande un único archivo a ancho completo y desplaza sus acciones, enlace principal poco distinguible, cierre de notificación/pickers inconsistente. No revisión individual al pixel de 110 imágenes, ni WCAG completo.

EJECUTADO: CSS acotado al administrador en admin/operability.css, sin cambios de paleta ni JS funcional: superficies lista/detalle sin doble marco, filas con separador y selección por acento y aria-pressed existente, filtros discretos, estado correo sin caja adicional; acciones secundarias de firmas y cierres coherentes, target 40px escritorio/44px móvil (firma conserva 48px), galería grid auto-fill y thumbnail max-height 180px sin alterar imagen enviada; jerarquía de aplicar enlace usando tokens primarios, compactación selectores móviles. Caché operability versionada. Nuevas aserciones de escena: bordes/sombras, estado selección, cierre, miniatura y jerarquía enlace. No se reemplazaron glifos por SVG todavía, no se tocaron decisiones, envío, permisos ni comportamiento de navegación. NO_VERIFICADO nuevo CI ni estética de nuevas capturas. Pendiente consolidación de iconos locales/acciones de ventana, accesibilidad adicional, riesgo guardado preferencias, benchmark, historial, retención/consentimiento CCO, R07 definitivo y R08. R09 NO-GO, producción intacta.


### I00-A — Corrección de referencia obsoleta en auditoría visual

VERIFICADO: run 48126870468 para 79680dd721a1f9395009ffba09dc502ac23e6ecb, rollback-legacy 147692151975 SUCCESS; integrated 147692146454 FAILURE en leads-detail 320 dark, aserción "lead list uses quiet surface". Node, biblioteca, selector, scheduler, categorías, R06 y SQL PASS; captura leads-list 320 dark PASS; artefacto completo y R07 omitidos. Al seleccionar una solicitud, compactRow ejecuta render() y sustituye los nodos de lista/detalle; la aserción consultaba getComputedStyle(items[0]) de la lista previa. EJECUTADO b6298ae268c72cab0ce01380b3a5fa9ab705e301: consulta la lista y las tres filas vigentes, comprueba conexión de todos los nodos y exige borde superior de 0px y sombra none en todas las filas, con valores computados en el diagnóstico. No se modifica runtime, CSS ni criterios de aceptación, ni se presume resolución definitiva antes de CI. A_EJECUTAR validar nuevo QA exacto, inspeccionar artefacto y unificar iconografía SVG; pendientes preferencias concurrentes, benchmark, historial, retención/consentimiento CCO, R07 definitivo/R08. R09 NO-GO; sin producción.


### I00-A — Catálogo SVG compartido y estados accesibles

VERIFICADO: SHA b4f49a33d04a968f4c8d954fd50f8ccdaace0290, run 48127709159 integrated 147695147514 y rollback-legacy 147695148189 SUCCESS, 20 reportes / 1450 comprobaciones registradas, SQL/R07 preliminar PASS. Artefacto 16197992183 descargado, SHA256 1da86fa2e9328028cfe2cf70b8e1c9836d6db7252be3d296b83bb249df939e17 coincide, manifest SHA exacto, 110 capturas PASS. Inspección de 70 PNG de escenas nuevas mediante planchas: superficies de Solicitudes y controles secundarios más discretos, miniaturas acotadas, CTA de enlace visible, cierres coherentes; conservados temas, CTAs y navegación. No auditoría pixel a pixel ni WCAG completa.

EJECUTADO: se amplía exclusivamente theme/icons.svg con star/minimize/maximize/restore-window y se reutilizan close/trash. Decorador theme/modern.js reconoce button[data-cga-icon-only][aria-label] y solo símbolos permitidos, con aria-hidden, focusable=false y un SVG local versionado; actualiza restauración según aria-expanded/pressed, idempotente ante rerender; observer restringido por selector y atributos en administrador, no vuelve a envolver campos ni modifica lógica comercial. Conserva glifos fallback antes de cargar decorador y nombres accesibles/handlers existentes. Opt-in de cierres configuración, compositor, selector, firma y notificaciones, quitar adjunto, favoritos biblioteca/selector/galería, destacado bandeja, minimizar/maximizar/restaurar y descartar. Estado estrella deriva de aria-pressed y fill currentColor. Formato de texto conserva iconografía específica, no se crea biblioteca nueva. CSS alinea tamaños/foco y mejora targets móviles sin cambiar paleta. Caché de módulos, modern.js, CSS y sprite versionada. Pruebas de módulos reales en fixtures con decorador local, unicidad/atributos SVG, estado estrella, cambio icono ventana y conservación CCO del borrador, cierres firma/selector/notificación y galería. NO_VERIFICADO nuevo CI, render de símbolos y matriz visual nueva; la biblioteca privada tiene opt-in pero no nueva escena de captura dedicada. A_EJECUTAR verificar QA/capturas, revisar riesgo de preferencias concurrentes y completar auditoría I00-A, benchmark conversaciones e historial, CCO, R07 definitivo y R08. R09 NO-GO, sin producción.


## 9. Estabilización conjunta I00 / CGM-20 / R07 / R08 — 2026-12-08

**Autoridad:** titular solicita avanzar los cinco bloques juntos. PLAN MASTER aprobado 05/12; CGM-20 P1 dentro de I00-C; decisión titular 29/11 sobre independencia Mail general (PR22, 618450703c943067a47417c06a1aaab89bd18c5e; `supabase/crm-mail-independent.review.sql`). La revisión del 08/12 es candidata aislada; no autoriza un corte de producción, ni activa purga o multi-recipient.

### 9.1 Evidencia base
VERIFICADO SHA 1330ef3319f36343a98fdeb60c92c8f46ec453fa, run 48137822238 integrated 147730982199 y rollback-legacy 147730982464 SUCCESS todos los pasos; 20 reportes y 1510 comprobaciones registradas; capturas, contrato SQL y R07 preliminar PASS. La iconografía del candidato exacto supera CI; nuevas capturas no inspeccionadas individualmente.

### 9.2 Preferencias y concurrencia
EJECUTADO: admin/panel.js y fixture real R06: lectura simultánea coalescida por actor/epoch; un guardado por sesión; reabrir panel durante guardado conserva formulario bloqueado, no inicia otro; respuesta válida actualiza caché y reinicia paginación/selección, error no altera caché y desbloquea, respuesta antigua no contamina sesión nueva. Tests diferidos de lectura, doble submit, reapertura, rechazo y cambio actor; cache-bust. No cambia RPC, esquema, permiso ni preferencia global. Límite: entre pestañas/dispositivos siguen vigentes las escrituras completas con último guardado exitoso; no se afirma CAS distribuido ni se agregan tablas/locks DB. QA nuevo NO_VERIFICADO.

### 9.3 Rendimiento de conversaciones
EJECUTADO: tests/i00-thread-benchmark.sql integrado en SQL CI PostgreSQL 17.12 aislado; 500/2000/5000 entrantes más igual número salientes; hilos cortos, pares y cadena de 500 nodos; 5 repeticiones de cinco escenarios por escala (75 llamadas), modo mensajes, agrupado, lector de hilo, drilldown y búsqueda. Verifica conteos, límite, claves y agrupación; reporta p50/p95/max y presupuesto preliminar 2 s (mensajes/hilo/búsqueda) y 5 s (agrupado/drilldown) mediante I00_BENCH JSON. Presupuestos técnicos propuestos, no SLA; se registran incumplimientos aunque no se pierda evidencia, y se mantienen como bloqueo de rendimiento para R08. Timeouts de seguridad. No carga real, no benchmarking en producción, no optimización a ciegas. Si el perfil demuestra costo cuadrático, priorizar reemplazo de expansión por semilla con algoritmo equivalente y tests comparativos; no modificar semántica de hilos, agrupación antes de paginar ni privacidad. Resultados NO_VERIFICADOS hasta CI.

### 9.4 Retención y consentimiento CCO
VERIFICADO autoridad y fuente exacta: decisión titular 29/11 declara correspondencia general independiente de decision_status/contact_preference laboral; PR22 SQL de siete argumentos no condiciona general a esos campos. SELECT agregado de solo lectura en Supabase al corte confirma RPC general actual sin referencia a ambos (md5 definición c5ba000d8d72ff77706582b847e317e0, solo service_role ejecuta); RPC explícita sí contiene ambos (md5 34f3cd2496877df8257cdfb02deeefdf). CGM-20 exige respetar consentimiento y privacidad. Se distingue alcance: general para correspondencia independiente, followup/rejection para solicitud laboral explícita. EJECUTADO únicamente en SQL candidato: controles labor contact_preference/decision_status de destinatarios extra limitados a contextos followup/rejection, sin asociación nueva ni relajación de guardas de dirección, reserva, duplicado, incertidumbre, cuota o confirmación. Test conserva bloqueo de copia laboral sin autorización y pendiente; general no hereda estados laborales por coincidencia de correo. No convierte confirmación del remitente en consentimiento del destinatario, no implementa ni presume registro general de exclusiones comerciales: CGM-20 permanece OFF hasta determinar evidencia/política de consentimiento general aplicable y validar proveedor. Decisión de interpretación documentada, reversible en revisión, sin DDL ni correo real.

Retención: tests/i00-cco-retention.sql contrasta reserva CCO en papelera >7 días (snapshot/body conservados) con general elegible redactado; detalle de destinatarios solo propietario; lista, agrupación y lector sin CCO; otro administrador no accede; no cron de purga activo en fixture. Mantener snapshot protegido provisionalmente, NO afirmar que se eliminó a los siete días ni que exista una duración definitiva de retención. No borrar/anonimizar snapshots de reserva por inferencia. Política a revisar antes de activar purga: separar redacción de contenido de metadata de idempotencia, determinar plazo/base de conservación de direcciones CCO, posible fingerprint irreversible de intentos retirados y efectos sobre reintentos/cupo/historial; no implementar esa transformación sin decisión y ensayo reversible. Gates: CCO OFF, purge OFF, sin cambio cuota/proveedor; resultado de nuevos tests NO_VERIFICADO.

### 9.5 R07 — Ensayo de migración y reversión consolidado
VERIFICADO solo lectura producción (sin contenido de mensajes, usuarios o objetos): PostgreSQL 170012; pg_cron 1.6.4, pg_net 0.20.4; auth.uid/jwt presentes; 11 tablas CRM/CV consultadas con RLS activo, ninguna de cuatro tablas candidatas consultadas presente; cola sin filas, pending/uncertain=0, un borrador V1; singleton scheduler enabled=true, cron cga-crm-scheduled-mail activo cada minuto; cga-mail-files privado, límite 5242880 bytes, nueve políticas relacionadas; Edge activos mail v55 JWT=true, inbound v43 JWT=false, scheduled v1 JWT=false, scanner-worker v25 JWT=true, document-expiry v2 JWT=false. Metadatos no equivalen a ejecutar runtime ni validar todos los bytes; la base del PR permanece fa55c9906a9e2f4a1ed381cbe8754b037d7060fc. No ejecutar DDL, detener cron ni modificar flags en el preflight. Releer cuando se autorice corte; fotografía no garantiza estabilidad.

EJECUTADO: diagnóstico rollback falla cerrado ante control scheduler ausente, habilitado o no singleton; ensayo exacto tres estados en transacción revertida. Inyección de fallo de segunda migración (schedule-actions) además de primera; verifica que la segunda no crea RPC parcial, que I00 y baseline sobreviven, luego aplica ambas en orden. Reapply de las dos migraciones ahora compara datos y catálogo (relaciones, columnas, ACL, RLS, constraints, índices, políticas, funciones, triggers). No equivale a rollback destructivo ni a equivalencia de Auth/Storage/pg_cron/pg_net/Edge real. QA nuevo NO_VERIFICADO.

Secuencia de corte propuesta, no ejecutada: congelar SHA candidato y base, CI exacto + R08 GO; inspección actualizada de catálogo, backups restaurables (sin copiar PII a evidencia), flags y cola, versiones/artefactos Edge y Pages; confirmar mecanismo de pausa, no habilitar multi ni purga; pausar despacho y escrituras afectadas en ventana autorizada, esperar resolución de trabajos en curso sin reintentos, preservar cola/drafts, aplicar SQL I00 en transacción y después acciones de scheduler; verificar RLS/ACL y datos/catálogo; desplegar backend compatible antes de frontend, verificar hashes/versiones, health/auth/Storage/nonce sin correo externo; validar operaciones con datos sintéticos en entorno autorizado, luego habilitar únicamente funciones aprobadas. Reanudar scheduler tras checks de compatibilidad y cola. Rollback: pausar nuevas escrituras/dispatch, conservar esquema aditivo y snapshots, ejecutar diagnóstico read-only exacto; si cualquiera de los bloqueos>0, NO bajar a legado incompatible, preservar versión compatible y remediar; solo si cero + pruebas y aprobación, regresar frontend primero y backend compatible después, no DROP, no redacción/destrucción de datos para forzar gate; verificar versión, filas, estado y reanudación. Falta prueba de runtime real y autorización independiente; R07 DEFINITIVO abierto.

### 9.6 R08 — Expediente para revisión independiente
EJECUTADO: inventario de revisiones PR55 al corte: 5 COMMENTED, ninguna APPROVED; no se crea una aprobación a nombre del autor. R08 no puede ser autocertificación. Revisor independiente debe fijar base/HEAD y comprobar diff real, hashes y suites exactas; repetir pruebas en entorno aislado, inspeccionar artefactos de 110 capturas, resultados benchmark (75 muestras), matrices RLS/ACL/CCO/consentimiento, cuotas e idempotencia, carrera prefs, reapply y fallo atómico de ambas migraciones, gate de rollback y dependencias runtime. Revisar issues: CCO retención/plazo y consentimiento general, transporte/proveedor real, archivos/AV/Storage, Auth/cron/net/Edge, accesibilidad WCAG completa y cualquier presupuesto de latencia excedido. Registrar hallazgo con severidad, archivo/línea, reproducción, evidencia, fix SHA y retest; bloquear P0/P1, no sustituir con autocomment; dictamen GO/NO-GO firmado por revisor distinto y vinculado al SHA exacto, nueva revisión si cambia código. Pendiente revisor independiente efectivo y resultado del nuevo CI. No marcar PR ready ni merge; R09 NO-GO.

### 9.7 Estado conjunto
Preferencias: implementado, nuevo QA pendiente. Rendimiento: benchmark instrumentado, medidas/optimización pendientes. CCO: semántica laboral/general reconciliada en candidato y prueba de retención conservadora, flag OFF; política definitiva/plazo/proveedor pendientes. R07: preflight read-only actualizado y ensayos reforzados, runtime real y gate de release pendiente. R08: expediente preparado, revisión independiente no realizada. R09 NO-GO. I01–I03 separados. Sin cambios productivos, envíos, DDL, purga, flags, ADN o nuevos servicios.
