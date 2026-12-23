# Pantalla de proyectos: entornos y actividad reciente

**Motivo:** con un solo proyecto la pantalla quedaba casi vacía. Se llena con datos que Zenv ya tiene y que ahorran pasos, no con relleno.

**Enfoques**
- **Entornos y actividad (elegido):** sirve igual con uno que con veinte proyectos. Requiere ampliar la API, sin migraciones.
- Solo entornos: menos código, pero sigue quedando hueco con un proyecto.
- Conectar GitHub: descartado por ahora. Listar repositorios no resuelve nada, y enviar variables a GitHub Actions abre otra vía de acceso a los secretos, fuera de la versión 1.

**Comportamiento**
- Cada proyecto muestra sus entornos con el número de variables y un enlace directo. Uno vacío lo dice, e invita a añadir variables solo a quien puede escribir en él.
- La actividad son los 8 últimos cambios de los proyectos de los que se es miembro en ese momento. Usa las mismas acciones que el historial: sin IP, lecturas, denegaciones ni valores. Sin eventos, no aparece.

**Fuera:** recomendaciones genéricas, gráficos, filtros y paginación. Para ver más está el historial de cada proyecto.
