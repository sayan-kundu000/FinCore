import { z } from 'zod';

export const LoginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const RegisterSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  fullName: z.string().min(2, 'Full name is required'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  phone: z.string().min(6, 'Enter a valid simulated phone number'),
  transactionPin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4 to 6 digits'),
});

export const BeneficiarySchema = z.object({
  name: z.string().min(2, 'Beneficiary name must be at least 2 characters'),
  accountNumber: z.string().min(4, 'Account number must be at least 4 characters'),
  bankCode: z.string().min(2, 'Bank code is required'),
  currency: z.enum(['USD', 'EUR', 'GBP']),
  nickname: z.string().optional(),
});

export const TransferSchema = z.object({
  sourceAccountId: z.string().uuid('Select a valid source wallet'),
  destinationAccountNumber: z.string().min(3, 'Enter destination account or choose a beneficiary'),
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Enter a valid amount with up to 2 decimal places')
    .refine((val) => Number(val) > 0, 'Amount must be greater than $0.00'),
  currency: z.enum(['USD', 'EUR', 'GBP']),
  description: z.string().max(240).optional(),
  transactionPin: z.string().optional(),
  simulateSettlementFailure: z.boolean().optional(),
});

export const DisputeSchema = z.object({
  transactionId: z.string().uuid('Select a settled transaction'),
  reasonCode: z.enum(['UNAUTHORIZED', 'DUPLICATE_CHARGE', 'AMOUNT_MISMATCH', 'SERVICE_NOT_RECEIVED', 'OTHER']),
  description: z.string().min(8, 'Describe the dispute in at least 8 characters'),
});
