import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ItemControlSchema,
  ReceiptPageQuerySchema,
  StockPageQuerySchema,
  UpdateWarehouseSchema,
  WarehouseSchema,
  type ItemControlInput,
  type ReceiptPage,
  type ReceiptPageQuery,
  type StockPage,
  type StockPageQuery,
  type UpdateWarehouseInput,
  type WarehouseInfo,
  type WarehouseInput,
} from '@konzia/shared';
import type { AuthContext } from '../auth/auth.types';
import { Auth } from '../auth/decorators';
import { ZodBody } from '../common/zod-body.pipe';
import { ForOrg, Org, type OrgContext } from '../tenancy/org-context';
import { WarehouseService } from './warehouse.service';

/** Entrepôts, contrôles à la réception et stock (R-3). Aucun coût dans ces réponses. */
@Controller('org')
export class WarehouseController {
  constructor(private readonly warehouse: WarehouseService) {}

  @Get('warehouses')
  @ForOrg('order.view')
  list(@Auth() auth: AuthContext, @Org() org: OrgContext): Promise<WarehouseInfo[]> {
    return this.warehouse.list(auth.userId, org);
  }

  @Post('warehouses')
  @ForOrg('warehouse.manage')
  create(
    @Auth() auth: AuthContext,
    @Org() org: OrgContext,
    @Body(new ZodBody(WarehouseSchema)) body: WarehouseInput,
  ): Promise<WarehouseInfo> {
    return this.warehouse.create(auth.userId, org, body);
  }

  @Patch('warehouses/:id')
  @ForOrg('warehouse.manage')
  update(
    @Auth() auth: AuthContext,
    @Org() org: OrgContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(UpdateWarehouseSchema)) body: UpdateWarehouseInput,
  ): Promise<WarehouseInfo> {
    return this.warehouse.update(auth.userId, org, id, body);
  }

  @Get('stock')
  @ForOrg('order.view')
  stock(
    @Auth() auth: AuthContext,
    @Org() org: OrgContext,
    @Query(new ZodBody(StockPageQuerySchema)) q: StockPageQuery,
  ): Promise<StockPage> {
    return this.warehouse.stock(auth.userId, org, q);
  }

  @Get('item-receipts')
  @ForOrg('order.view')
  receipts(
    @Auth() auth: AuthContext,
    @Org() org: OrgContext,
    @Query(new ZodBody(ReceiptPageQuerySchema)) q: ReceiptPageQuery,
  ): Promise<ReceiptPage> {
    return this.warehouse.receipts(auth.userId, org, q);
  }

  @Post('item-receipts')
  @ForOrg('stock.control')
  control(
    @Auth() auth: AuthContext,
    @Org() org: OrgContext,
    @Body(new ZodBody(ItemControlSchema)) body: ItemControlInput,
  ): Promise<{ count: number }> {
    return this.warehouse.control(auth.userId, org, body);
  }
}
