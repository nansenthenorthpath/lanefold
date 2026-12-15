import { Injectable } from '@nestjs/common';

@Injectable()
export class ShutdownState {
  private stopping = false;

  begin(): void {
    this.stopping = true;
  }

  get draining(): boolean {
    return this.stopping;
  }
}
