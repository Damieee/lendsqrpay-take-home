export interface AuthenticatedUser {
  id: number;
  walletId: number;
  email: string;
}

export interface UserRow {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  password_hash: string;
  status: 'active' | 'suspended';
  created_at: Date;
  updated_at: Date;
}
