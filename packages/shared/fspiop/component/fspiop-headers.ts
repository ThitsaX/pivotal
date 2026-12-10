// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import { FspiopDates } from './fspiop-dates';

export type FspiopHeadersMap = Record<string, string>;

function createHeaders(
    traceparent: string | null,
    accept: string | null,
    contentType: string,
    source: string,
    destination?: string | null,
): FspiopHeadersMap {

    const headers: FspiopHeadersMap = {};

    if (accept != null) {
        headers[FspiopHeaders.Names.ACCEPT] = accept;
    }

    if (traceparent != null) {
        headers[FspiopHeaders.Names.TRACE_PARENT] = traceparent;
    }

    headers[FspiopHeaders.Names.CONTENT_TYPE] = contentType;
    headers[FspiopHeaders.Names.DATE] = FspiopDates.forRequestHeader();
    headers[FspiopHeaders.Names.FSPIOP_SOURCE] = source;

    if (destination != null) {
        headers[FspiopHeaders.Names.FSPIOP_DESTINATION] = destination;
    }

    return headers;
}

export class FspiopHeaders {
}

export namespace FspiopHeaders {

    export class Names {

        static readonly ACCEPT = 'accept';

        static readonly TRACE_PARENT = 'traceparent';

        static readonly CONTENT_TYPE = 'content-type';

        static readonly DATE = 'date';

        static readonly FSPIOP_SOURCE = 'fspiop-source';

        static readonly FSPIOP_DESTINATION = 'fspiop-destination';

        static readonly FSPIOP_HTTP_METHOD = 'fspiop-http-method';

        static readonly FSPIOP_SIGNATURE = 'fspiop-signature';

        static readonly FSPIOP_ENCRYPTION = 'fspiop-encryption';

        static readonly FSPIOP_URI = 'fspiop-uri';
    }

    export namespace Values {

        export class Parties {

            static readonly ACCEPT = 'application/vnd.interoperability.parties+json;version=2.0';

            static readonly CONTENT_TYPE = 'application/vnd.interoperability.parties+json;version=2.0';

            static forRequest(
                traceparent: string | null,
                payer: string,
                payee?: string | null,
            ): FspiopHeadersMap {
                return createHeaders(traceparent, Parties.ACCEPT, Parties.CONTENT_TYPE, payer, payee);
            }

            static forResult(traceparent: string | null, payer: string, payee: string): FspiopHeadersMap {
                return createHeaders(traceparent, Parties.ACCEPT, Parties.CONTENT_TYPE, payee, payer);
            }
        }

        export class Quotes {

            static readonly ACCEPT = 'application/vnd.interoperability.quotes+json;version=2.0';

            static readonly CONTENT_TYPE = 'application/vnd.interoperability.quotes+json;version=2.0';

            static forRequest(traceparent: string | null, payer: string, payee: string): FspiopHeadersMap {
                return createHeaders(traceparent, Quotes.ACCEPT, Quotes.CONTENT_TYPE, payer, payee);
            }

            static forResult(traceparent: string | null, payer: string, payee: string): FspiopHeadersMap {
                return createHeaders(traceparent, null, Quotes.CONTENT_TYPE, payee, payer);
            }
        }

        export class Transfers {

            static readonly ACCEPT = 'application/vnd.interoperability.transfers+json;version=2.0';

            static readonly CONTENT_TYPE = 'application/vnd.interoperability.transfers+json;version=2.0';

            static forRequest(traceparent: string | null, payer: string, payee: string): FspiopHeadersMap {
                return createHeaders(traceparent, Transfers.ACCEPT, Transfers.CONTENT_TYPE, payer, payee);
            }

            static forResult(traceparent: string | null, payer: string, payee: string): FspiopHeadersMap {
                return createHeaders(traceparent, null, Transfers.CONTENT_TYPE, payee, payer);
            }
        }

        export class TransactionRequests {

            static readonly ACCEPT = 'application/vnd.interoperability.transactionRequests+json;version=1.1';

            static readonly CONTENT_TYPE = 'application/vnd.interoperability.transactionRequests+json;version=1.1';

            /** Payee initiates; source = payee, destination = payer. */
            static forRequest(traceparent: string | null, payee: string, payer: string): FspiopHeadersMap {
                return createHeaders(
                    traceparent,
                    TransactionRequests.ACCEPT,
                    TransactionRequests.CONTENT_TYPE,
                    payee,
                    payer,
                );
            }

            static forResult(traceparent: string | null, payee: string, payer: string): FspiopHeadersMap {
                return createHeaders(traceparent, null, TransactionRequests.CONTENT_TYPE, payer, payee);
            }
        }

        export class Participants {

            static readonly ACCEPT = 'application/vnd.interoperability.participants+json;version=2.0';

            static readonly CONTENT_TYPE = 'application/vnd.interoperability.participants+json;version=2.0';

            static forRequest(
                traceparent: string | null,
                source: string,
                destination?: string | null,
            ): FspiopHeadersMap {
                return createHeaders(traceparent, Participants.ACCEPT, Participants.CONTENT_TYPE, source, destination);
            }

            static forResult(
                traceparent: string | null,
                source: string,
                destination?: string | null,
            ): FspiopHeadersMap {
                return createHeaders(traceparent, Participants.ACCEPT, Participants.CONTENT_TYPE, source, destination);
            }
        }
    }
}
