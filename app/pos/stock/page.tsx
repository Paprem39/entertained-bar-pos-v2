'use client'

import InventoryManager from '../../component/InventoryManager'

export default function PosStockPage() {
  return <InventoryManager backHref="/pos" backLabel="← กลับหน้า POS" defaultTab="stocks" />
}