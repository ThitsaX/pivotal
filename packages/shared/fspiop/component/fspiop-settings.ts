// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import { FspiopVerifyMode } from './fspiop-verify-mode';

/**
 * FSPIOP runtime settings.
 *
 * Plain value holder — the consumer is responsible for constructing it
 * with values from any source (env, config service, database, etc.) and
 * registering it as a NestJS provider.
 *
 * @example — env-based provider in a consumer module
 * {
 *   provide: FspiopSettings,
 *   useFactory: () => new FspiopSettings(
 *     process.env['FSPIOP_SWITCH_ID']       ?? '',
 *     process.env['FSPIOP_PARTIES_URL']     ?? '',
 *     process.env['FSPIOP_QUOTES_URL']      ?? '',
 *     process.env['FSPIOP_TRANSFERS_URL']   ?? '',
 *     process.env['FSPIOP_TRANSACTION_REQUESTS_URL'] ?? '',
 *     process.env['FSPIOP_USE_JWS']         === 'true',
 *     process.env['FSPIOP_USE_MUTUAL_TLS']  === 'true',
 *     ApiType.FSPIOP,
 *     false,
 *     FspiopVerifyMode.parse(process.env['FSPIOP_JWS_VERIFY_MODE']),
 *   ),
 * }
 */

import {ApiType} from '@shared/iso20022/api-type';

export class FspiopSettings {
    constructor(
        public readonly switchId: string,
        public readonly partiesUrl: string,
        public readonly quotesUrl: string,
        public readonly transfersUrl: string,
        public readonly transactionRequestsUrl: string,
        public readonly useJws: boolean,
        public readonly useMutualTls: boolean,
        public readonly apiType: ApiType,
        public readonly validateTarget: boolean,

        /**
         * Verification mode for sources with no `participant_key` row of their own.
         *
         * Per-source rows override this. It stays `Off` by default so that enabling `useJws` turns
         * on *signing* without silently starting to reject inbound traffic — the two directions
         * cut over on different schedules and must be switched independently.
         */
        public readonly defaultJwsVerifyMode: FspiopVerifyMode = FspiopVerifyMode.Off,
    ) {
    }
}
