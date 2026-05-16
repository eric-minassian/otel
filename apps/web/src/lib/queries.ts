import type { CreateOrderRequest, Order, OrderListResponse, Report, User } from '@otel-ref/shared';
import { queryOptions } from '@tanstack/react-query';
import { apiFetch } from './api';

export const ordersQuery = (page: number, pageSize = 20) =>
  queryOptions({
    queryKey: ['orders', { page, pageSize }],
    queryFn: () => apiFetch<OrderListResponse>(`/orders?page=${page}&pageSize=${pageSize}`),
  });

export const orderQuery = (id: string) =>
  queryOptions({
    queryKey: ['orders', id],
    queryFn: () => apiFetch<Order>(`/orders/${id}`),
  });

export const meQuery = () =>
  queryOptions({
    queryKey: ['me'],
    queryFn: () => apiFetch<User>('/users/me'),
  });

export const reportQuery = () =>
  queryOptions({
    queryKey: ['reports', 'heavy'],
    queryFn: () => apiFetch<Report>('/reports/heavy'),
    staleTime: 60_000,
  });

export const createOrder = (body: CreateOrderRequest) =>
  apiFetch<Order>('/orders', { method: 'POST', body: JSON.stringify(body) });

export const login = (email: string) =>
  apiFetch<{ token: string }>('/auth/login', { method: 'POST', body: JSON.stringify({ email }) });
