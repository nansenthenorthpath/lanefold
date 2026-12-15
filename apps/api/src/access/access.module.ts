import { Global, Module } from '@nestjs/common';
import { BoardAccessGuard } from './board-access.guard';
import { MembershipService } from './membership.service';

@Global()
@Module({ providers: [MembershipService, BoardAccessGuard], exports: [MembershipService, BoardAccessGuard] })
export class AccessModule {}
