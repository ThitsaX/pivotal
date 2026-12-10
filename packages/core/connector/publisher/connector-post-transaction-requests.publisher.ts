// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {NatsClientService} from '@shared/nats';
import {TransactionRequestsPostRequest} from '@shared/fspiop';
import {resolveFspiopStream} from '../consumer/listener/fspiop-stream.resolver';

/**
 * Notifies the payer DFSP connector that a request-to-pay arrived from the Hub.
 * Subject uses payerFsp (the FSP that must confirm RECEIVED).
 */
export class ConnectorPostTransactionRequestsPublisher {

    static subjectFor(payerFsp: string): string {
        return `fspiop.${payerFsp}.post.transactionRequests`;
    }

    constructor(private readonly nats: NatsClientService) {}

    async publish(message: ConnectorPostTransactionRequestsPublisher.Message): Promise<void> {
        const js = this.nats.nc.jetstream();
        const subject = ConnectorPostTransactionRequestsPublisher.subjectFor(message.payerFsp);
        const jsm = await js.jetstreamManager();

        await resolveFspiopStream(jsm, subject);
        await js.publish(subject, this.nats.codec.encode(message));
    }
}

export namespace ConnectorPostTransactionRequestsPublisher {

    export class Message {
        constructor(
            public readonly correlationId: string | null,
            public readonly payerFsp: string,
            public readonly payeeFsp: string,
            public readonly request: TransactionRequestsPostRequest,
        ) {}
    }
}
