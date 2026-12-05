'use client'

import InventoryManager from '../../component/InventoryManager'

export default function AdminStockPage() {
  return <InventoryManager backHref="/dashboard" backLabel="← กลับหน้าหลัก Admin" defaultTab="stocks" />
}