# Biblioteca documental — incremento de ciclo de vida (propuesta)
Estado: PLAN / no autorizado borrado productivo por este documento.

## Contrato funcional solicitado
- Biblioteca es el catálogo de archivos propios autorizados, no únicamente CV.
- Permanencia: indefinida o temporal, independiente de la clasificación CV general/personalizado u otro documento.
- El usuario elige título, clasificación, retención del original y, si corresponde, duración de cada enlace.
- Share mantiene un único original en Storage privado. La URL contiene un slug elegido por el operador y un token aleatorio. No se reemplaza el token por un slug público.
- Un archivo indefinido no se destruye por vencimiento/revocación de un enlace. Puede quedar sin enlaces.
- Un temporal tiene fecha de vencimiento inequívoca de servidor; sus enlaces no podrán superar esa fecha ni ser indefinidos. Al vencer se deniega acceso inmediatamente y se revocan sus enlaces; limpieza física posterior por job idempotente, con reintentos y evidencia, mediante API Storage, nunca DELETE directo a storage.objects.
- Liberar slug al vencer/revocar; para nuevos enlaces, garantizar unicidad de slug entre activos. Preservar los grants existentes y no apropiarse de sus nombres. El token anterior sigue inválido aun cuando se reutiliza el slug.
- Indefinido significa sin vencimiento temporal, no sin cuota: preservar límites operativos actuales salvo decisión explícita.
- Los tipos de archivo no-CV de la biblioteca pueden ser los formatos ya admitidos por Mail y el escáner. Share actualmente solo admite PDF; ampliar distribución a otros tipos exige revisar validación de contenido, MIME/Content-Disposition, escáner y límites. No etiquetar documentos no-CV como CV para eludir restricciones.

## Incremento técnico propuesto
1. Inventario de dependencias de portfolio_crm_files, catálogo, imágenes reutilizables, adjuntos, borradores, histórico de correo, asignaciones de CV y referencias Share. Baseline y backup. Conservar los originales actuales como permanentes por defecto; no convertir ni destruir archivos existentes por inferencia.
2. Extender metadatos de archivo con permanencia, expires_at, estado de limpieza y clasificación de biblioteca independiente de library_kind histórico. Migración compatible y explícita. No crear un segundo depósito.
3. Impedir que temporales se conviertan inadvertidamente en fuente de asignaciones persistentes. Evitar deduplicación entre temporal y permanente que pudiera causar destrucción de un original permanente. Definir comportamiento de adjuntos e imágenes de borradores/historial antes de aceptar temporales en esos flujos.
4. Aplicar checks server-side de vigencia de archivo en selección, emisión, descarga, portal y envío, sin confiar en reloj del cliente. Publicación con plazo acotado; probar concurrencia emisión/expiración.
5. Integrar Worker/Edge management ya desarrollado con el nuevo diálogo de enlaces. Revocar todos los grants por file_id/owner sin tocar otros documentos; limpiar expirados y aplicar unicidad de slug en transacción del DO. Preservar legacy y namespace. Agregar normalización segura de /admin/share sin barra final.
6. Job de limpieza acotado y observable, con autoridad mínima: marcar expirado, asegurar denegación, revocar referencias, eliminar el objeto vía Storage API y solo después eliminar/anonimizar metadata operacional según dependencias. Persistir comprobante mínimo sin token, bytes ni datos de destinatario. Reintento seguro si falla cualquier tramo; nunca usar borrado masivo por nombre o fecha sin ID/owner y guardas.
7. UI: pestañas/filtros Indefinidos / Temporales / Archivados, clasificación opcional CV, vigencia de archivo separada de vigencia de enlace, fecha de vencimiento visible, indicador de limpieza; gestión de enlaces desde CRM. Solo modificar la biblioteca y flujos afectados, no reestructurar el backend entero.

## Criterios de aceptación
- Documento permanente con enlace vencido/revocado: bytes y metadata originales intactos.
- Temporal vencido: descarga y emisión denegadas incluso si el job se retrasa; links invalidados; objeto privado eliminado por API y metadata reconciliada; nombre disponible para nuevo grant, token anterior 404.
- No se permite duración mayor a la del temporal, incluidos grants sin fecha.
- No duplicación de originales ni borrado de fuente permanente por deduplicación.
- No afectación a CV asignados, adjuntos históricos, registros de auditoría ni otros propietarios.
- Worker conserva cuotas, tokens antiguos inválidos y grants legacy; nuevas colisiones de slug se rechazan explícitamente.
- QA aislada con reloj controlado, casos de fallo parcial, reintento, concurrencia y prueba de restauración; aceptación productiva con fixture, no con archivos reales.
- Apertura de limpieza automática solamente luego de QA y verificación de inventario. No desplegar cron destructivo sin estas guardas.

## Dependencias
- Worker management candidato en rama qa/share-crm-management-20261204 (requiere deploy autorizado).
- CRM/Edge management candidato en rama qa/crm-share-management-20261204 (reconciliar con el nuevo diálogo antes de desplegar).
- La interfaz de nombre/vigencia/copia es independiente y usa el contrato Share actual.
