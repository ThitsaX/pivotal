// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {PartyIdType} from '../dto/party-id-type';

/**
 * Builds NATS JetStream subject strings for FSPIOP response correlation.
 *
 * All subjects share the `pivotal.fspiop.response.` prefix so they route into a single
 * JetStream stream (PIVOTAL_FSPIOP_RESPONSE). The prefix is deliberately *outside* the
 * `fspiop.*` namespace used by connector teams for their command stream — it prevents
 * a JetStream subject-overlap collision and means external connector implementations
 * (pivotal-connector-nestjs, pivotal-connector-java, etc.) need zero awareness of this
 * channel.
 *
 * The token following the prefix encodes the resource and outcome (`parties`,
 * `parties-error`, `quotes`, `quotes-error`, `transfers`, `transfers-error`). The
 * remainder uniquely identifies the in-flight request:
 *
 *   - Parties:   payer:payee:partyIdType:partyId[:subId]
 *     (Parties callbacks are addressed by FSPIOP resource path, not by a transaction id,
 *      so two concurrent waiters on the same tuple both receive the message — preserved
 *      by giving each outbound replica its own JetStream consumer.)
 *
 *   - Quotes / Transfers: payer:{quoteId|transferId}
 *     (Already unique per request.)
 *
 * Example:
 *   forSuccess('DFSP-A', 'DFSP-B', PartyIdType.Msisdn, '0612345678')
 *     → "pivotal.fspiop.response.parties:DFSP-A:DFSP-B:MSISDN:0612345678"
 */
export class FspiopPubSubSubjects {
}

export namespace FspiopPubSubSubjects {

    const PREFIX = 'pivotal.fspiop.response.';

    export class Parties {

        // This token is only used by the local waiter map; callbacks still publish a concrete payee FSP.
        private static readonly ANY_PAYEE = '_any_';

        private constructor() {
        }

        static forSuccess(
            payer: string,
            payee: string | null | undefined,
            partyIdType: PartyIdType,
            partyId: string,
            subId?: string,
        ): string {
            const base = `${PREFIX}parties:${payer}:${payee ?? Parties.ANY_PAYEE}:${partyIdType}:${partyId}`;
            return subId != null && subId.length > 0 ? `${base}:${subId}` : base;
        }

        static forError(
            payer: string,
            payeeOrHub: string | null | undefined,
            partyIdType: PartyIdType,
            partyId: string,
            subId?: string,
        ): string {
            const base = `${PREFIX}parties-error:${payer}:${payeeOrHub ?? Parties.ANY_PAYEE}:${partyIdType}:${partyId}`;
            return subId != null && subId.length > 0 ? `${base}:${subId}` : base;
        }

        static toAnyPayeeSubject(subject: string): string | null {
            const successPrefix = `${PREFIX}parties:`;
            const errorPrefix = `${PREFIX}parties-error:`;
            const prefix = subject.startsWith(successPrefix)
                ? successPrefix
                : subject.startsWith(errorPrefix)
                    ? errorPrefix
                    : null;

            if (prefix == null) {
                return null;
            }

            const tokens = subject.slice(prefix.length).split(':');
            if (tokens.length < 4) {
                return null;
            }

            tokens[1] = Parties.ANY_PAYEE;
            return `${prefix}${tokens.join(':')}`;
        }
    }

    export class Quotes {

        private constructor() {
        }

        static forSuccess(payer: string, quoteId: string): string {
            return `${PREFIX}quotes:${payer}:${quoteId}`;
        }

        static forError(payer: string, quoteId: string): string {
            return `${PREFIX}quotes-error:${payer}:${quoteId}`;
        }
    }

    export class Transfers {

        private constructor() {
        }

        static forSuccess(payer: string, transferId: string): string {
            return `${PREFIX}transfers:${payer}:${transferId}`;
        }

        static forError(payer: string, transferId: string): string {
            return `${PREFIX}transfers-error:${payer}:${transferId}`;
        }
    }

    /**
     * Request-to-pay callbacks. The waiter is the FSP that sent POST /transactionRequests
     * (the payee). Subject key is payeeFsp + transactionRequestId.
     */
    export class TransactionRequests {

        private constructor() {
        }

        static forSuccess(payee: string, transactionRequestId: string): string {
            return `${PREFIX}transactionRequests:${payee}:${transactionRequestId}`;
        }

        static forError(payee: string, transactionRequestId: string): string {
            return `${PREFIX}transactionRequests-error:${payee}:${transactionRequestId}`;
        }
    }
}
