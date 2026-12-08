/** Gera um par Ed25519 para assinatura dos access tokens. Guarde no cofre de segredos do ambiente. */
import { generateKeyPairSync, randomBytes } from 'node:crypto';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const priv = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
const pub = publicKey.export({ format: 'pem', type: 'spki' }).toString();

console.log(`JWT_PRIVATE_KEY=${Buffer.from(priv).toString('base64')}`);
console.log(`JWT_PUBLIC_KEY=${Buffer.from(pub).toString('base64')}`);
console.log(`JWT_KEY_ID=k${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`);
console.log(`IP_HASH_SECRET=${randomBytes(32).toString('base64url')}`);
