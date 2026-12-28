// SPDX-License-Identifier: Apache-2.0
import {Injectable, Logger, OnModuleDestroy, OnModuleInit} from '@nestjs/common';
import {DisputeRepository} from './dispute.repository';

@Injectable()
export class DisputeScheduler implements OnModuleInit, OnModuleDestroy {

    private readonly logger = new Logger(DisputeScheduler.name);
    private timer?: NodeJS.Timeout;
    private running = false;

    constructor(private readonly repository: DisputeRepository) {}

    onModuleInit(): void {
        this.timer = setInterval(() => void this.run(), 10_000);
        this.timer.unref();
        void this.run();
    }

    onModuleDestroy(): void {
        clearInterval(this.timer);
    }

    private async run(): Promise<void> {
        if (this.running) {
            return;
        }
        this.running = true;
        try {
            await this.repository.openPossibleDisputes(new Date());
        } catch (error) {
            this.logger.error('Could not open possible disputes.', error instanceof Error ? error.stack : String(error));
        } finally {
            this.running = false;
        }
    }
}
