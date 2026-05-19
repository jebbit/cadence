import { ulid } from 'ulid';

/** Generate a new ULID string (26-char Crockford-base32). */
export function newId(): string {
  return ulid();
}
