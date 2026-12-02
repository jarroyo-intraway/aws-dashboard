import bcrypt from 'bcryptjs';

/** Parsea AUTH_USERS: "usuario:hashBcrypt,usuario2:hash2". */
export function parseUsers(s: string): Map<string, string> {
  const users = new Map<string, string>();
  for (const entry of s.split(',')) {
    const trimmed = entry.trim();
    const i = trimmed.indexOf(':');
    if (i <= 0) continue;
    users.set(trimmed.slice(0, i), trimmed.slice(i + 1));
  }
  return users;
}

// Hash ficticio para que un usuario inexistente cueste lo mismo que uno real.
const DUMMY_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8.1ZZbn6vCi2t5I5aC8lrQZbVsKSWa';

export async function verifyUser(users: Map<string, string>, user: string, password: string): Promise<boolean> {
  const hash = users.get(user);
  const ok = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  return Boolean(hash) && ok;
}
