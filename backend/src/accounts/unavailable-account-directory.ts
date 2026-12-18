import { ServiceUnavailableException } from '@nestjs/common';
import { AccountDirectory, type Account } from './account-directory';

/** No account source configured. Sign-in checks `available` and answers 503. */
export class UnavailableAccountDirectory extends AccountDirectory {
  readonly available = false;
  readonly passwordChanges = false;

  findByEmail(): Promise<Account | null> {
    return Promise.reject(new ServiceUnavailableException());
  }

  setPassword(): Promise<void> {
    return Promise.reject(new ServiceUnavailableException());
  }
}
