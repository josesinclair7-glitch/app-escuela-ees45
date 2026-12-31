import { openCliDb } from "./db-cli";

const { close } = await openCliDb();
console.log("✓ Migraciones PostgreSQL y trigger de inmutabilidad audit_log aplicados.");
await close();
