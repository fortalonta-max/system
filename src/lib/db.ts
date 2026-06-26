// Local-first data layer. Currently backed by Dexie (IndexedDB) so the app
// runs in the Lovable browser preview. In the packaged Electron build this
// module will be swapped for a thin wrapper over `window.api` (IPC -> SQLite).
import Dexie, { type Table } from "dexie";

export type UserRole = "admin" | "employee";

export interface User {
  id?: number;
  username: string;
  password_hash: string;
  salt: string;
  role: UserRole;
  created_at: number;
  last_login?: number;
}

export interface Category { id?: number; name: string; name_ar?: string; }

export type PackSize = 4 | 6 | 9 | 12;
export const PACK_SIZES: PackSize[] = [4, 6, 9, 12];

export interface PackTier {
  size: PackSize;
  cost: number;
  price: number;
  barcode?: string;
  enabled: boolean;
}

export interface Product {
  id?: number;
  sku: string;
  barcode?: string;
  name: string;
  name_ar?: string;
  category_id?: number;
  cost_price: number;
  sell_price: number;
  tax_rate: number; // percent
  image?: string; // data URL
  stock_qty: number; // base units
  min_stock: number;
  is_active: number; // 0/1 for IDB indexability
  packs?: PackTier[]; // optional tiered pack pricing
  created_at: number;
  updated_at: number;
}

export interface Customer {
  id?: number;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  balance: number; // positive = customer owes us
  created_at: number;
}

export interface Supplier {
  id?: number;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  created_at: number;
}

export interface SaleItem {
  product_id: number;
  name: string;
  qty: number;          // number of packs sold (or units if pack_size = 1)
  pack_size: number;    // 1 = unit, otherwise 4/6/9/12
  price: number;        // price per pack
  cost: number;         // cost per pack (frozen at sale time)
  discount: number;
  subtotal: number;     // price * qty
  base_units: number;   // pack_size * qty (for stock + reports)
}

export interface Sale {
  id?: number;
  invoice_no: string;
  customer_id?: number;
  customer_name?: string;
  items: SaleItem[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paid: number;
  delivery_cost: number;         // delivery fee charged to the customer (added to total)
  actual_delivery_cost?: number; // merchant's actual shipping expense (deducted from profit)
  payment_method: "cash" | "card" | "credit";
  created_at: number;
  created_by: string;
}

export interface PurchaseItem {
  product_id: number;
  name: string;
  qty: number;
  cost: number;
  subtotal: number;
}

export interface Purchase {
  id?: number;
  ref_no: string;
  supplier_id?: number;
  supplier_name?: string;
  items: PurchaseItem[];
  total: number;
  paid: number;
  notes?: string;
  created_at: number;
  created_by: string;
}

export interface StockMovement {
  id?: number;
  product_id: number;
  type: "sale" | "purchase" | "adjustment" | "return";
  qty: number; // negative for outflow
  ref?: string;
  created_at: number;
}

export interface Setting { key: string; value: string; }

export interface AuditLog {
  id?: number;
  user: string;
  action: string;
  entity: string;
  entity_id?: number | string;
  created_at: number;
}

export type AccountingEntryType = "expense" | "revenue";
export type ExpenseCategory = "raw_materials" | "advertising" | "other";

export interface AccountingEntry {
  id?: number;
  type: AccountingEntryType;
  // For expenses: "raw_materials" | "advertising" | "other"
  // For revenues: "revenue"
  category: string;
  description: string;
  amount: number;
  date: number;       // business date (local midnight timestamp)
  created_at: number;
  created_by: string;
}

class AppDB extends Dexie {
  users!: Table<User, number>;
  categories!: Table<Category, number>;
  products!: Table<Product, number>;
  customers!: Table<Customer, number>;
  suppliers!: Table<Supplier, number>;
  sales!: Table<Sale, number>;
  purchases!: Table<Purchase, number>;
  stock_movements!: Table<StockMovement, number>;
  settings!: Table<Setting, string>;
  audit!: Table<AuditLog, number>;
  accounting!: Table<AccountingEntry, number>;

  constructor() {
    super("sims_db");
    this.version(1).stores({
      users: "++id, &username, role",
      categories: "++id, name",
      products: "++id, &sku, barcode, name, category_id, is_active",
      customers: "++id, name, phone",
      suppliers: "++id, name, phone",
      sales: "++id, &invoice_no, customer_id, created_at",
      purchases: "++id, &ref_no, supplier_id, created_at",
      stock_movements: "++id, product_id, type, created_at",
      settings: "&key",
      audit: "++id, entity, created_at",
    });
    // Version 2 adds the accounting table for manual expenses & revenues
    this.version(2).stores({
      accounting: "++id, type, category, date, created_at",
    });
  }
}

let _db: AppDB | null = null;
export function db(): AppDB {
  if (typeof window === "undefined") {
    // SSR guard: return a fake that throws if used. Components must call client-side only.
    throw new Error("db() called on server");
  }
  if (!_db) _db = new AppDB();
  return _db;
}

export const DEFAULT_SETTINGS: Record<string, string> = {
  store_name: "My Store",
  store_address: "",
  store_phone: "",
  currency: "USD",
  currency_symbol: "$",
  tax_default: "0",
  language: "en",
  theme: "dark",
  backup_interval_days: "7",
  last_backup: "",
};
