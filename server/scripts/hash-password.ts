import bcrypt from 'bcryptjs';
import { createInterface } from 'node:readline';

const rl = createInterface({ input: process.stdin });
rl.once('line', (pw) => {
  console.log(bcrypt.hashSync(pw.trim(), 10));
  rl.close();
});
