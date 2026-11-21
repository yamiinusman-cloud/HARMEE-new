#!/usr/bin/env node
// Operator tool: grant a platform role to an existing account.
// Usage: DB_PATH=data/super-app.db node src/cli/grant-role.js <email> <verifier|admin>
import { openDatabase } from '../db/connection.js';
import { grantRole } from '../kernel/rbac.js';
import path from 'node:path';

const [email, role] = process.argv.slice(2);
if (!email || !role) {
  console.error('Usage: node src/cli/grant-role.js <email> <verifier|admin>');
  process.exit(2);
}

const db = openDatabase(process.env.DB_PATH ?? path.join('data', 'super-app.db'));
const user = db.prepare('SELECT user_id FROM iam_user_accounts WHERE lower(email) = ?').get(email.toLowerCase());
if (!user) {
  console.error('No account with that email.');
  process.exit(1);
}
grantRole(db, user.user_id, role);
console.log(`Granted ${role} to ${email.toLowerCase()}.`);
db.close();
