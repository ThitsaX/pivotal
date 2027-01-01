// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Snowflake} from '@shared/snowflake';
import {BeforeInsert, Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn} from 'typeorm';
import {SystemAssetKey} from './system-asset-key';

@Entity({name: 'system_assets'})
@Index('system_assets_01_uk_asset_key', ['assetKey'], {unique: true})
export class SystemAsset {

    @PrimaryColumn({type: 'bigint', name: 'id'})
    public id!: string;

    @Column({type: 'varchar', length: 128, name: 'asset_key'})
    public assetKey!: SystemAssetKey;

    @Column({type: 'varchar', length: 255, name: 'file_name'})
    public fileName!: string;

    @Column({type: 'varchar', length: 512, name: 'object_key'})
    public objectKey!: string;

    @Column({type: 'varchar', length: 100, name: 'content_type'})
    public contentType!: string;

    @Column({type: 'bigint', unsigned: true, name: 'file_size'})
    public fileSize!: string;

    @Column({type: 'bigint', name: 'created_by'})
    public createdBy!: string;

    @Column({type: 'bigint', name: 'updated_by'})
    public updatedBy!: string;

    @CreateDateColumn({type: 'datetime', name: 'created_at', precision: 0})
    public createdAt!: Date;

    @UpdateDateColumn({type: 'datetime', name: 'updated_at', precision: 0})
    public updatedAt!: Date;

    @BeforeInsert()
    assignId(): void {
        this.id ??= Snowflake.get().nextId().toString();
    }
}
