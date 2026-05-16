import { z } from 'zod';

export const OrderStatus = z.enum(['pending', 'paid', 'shipped', 'cancelled']);
export type OrderStatus = z.infer<typeof OrderStatus>;

export const Order = z.object({
  id: z.string().uuid(),
  customerId: z.string().uuid(),
  total: z.number().nonnegative(),
  status: OrderStatus,
  createdAt: z.string().datetime(),
});
export type Order = z.infer<typeof Order>;

export const OrderListResponse = z.object({
  items: z.array(Order),
  page: z.number().int().nonnegative(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});
export type OrderListResponse = z.infer<typeof OrderListResponse>;

export const CreateOrderRequest = z.object({
  customerId: z.string().uuid(),
  total: z.number().positive(),
});
export type CreateOrderRequest = z.infer<typeof CreateOrderRequest>;

export const User = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  role: z.enum(['user', 'admin']),
});
export type User = z.infer<typeof User>;

export const Report = z.object({
  generatedAt: z.string().datetime(),
  totalRevenue: z.number(),
  orderCount: z.number().int().nonnegative(),
  topCustomers: z.array(z.object({ customerId: z.string(), revenue: z.number() })),
});
export type Report = z.infer<typeof Report>;

export const ApiError = z.object({
  error: z.string(),
  message: z.string(),
  traceId: z.string().optional(),
});
export type ApiError = z.infer<typeof ApiError>;
