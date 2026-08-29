## Database schema

Command:

```bash
docker exec -it widgetplatform-db psql -U postgres -d widgetplatform -c "\dt"
```

Expected result:

```text
users
widgets
submissions
```

Result: PostgreSQL initialized successfully with the multi-tenant schema and indexes.
