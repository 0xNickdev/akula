import { existsSync } from "node:fs";

// Next.js loads .env itself. The worker and CLI run outside it and need this.
if (existsSync(".env")) process.loadEnvFile(".env");
