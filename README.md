CPR Baht Display (eb / ฿)

โมดูลสำหรับ Foundry VTT (ระบบ Cyberpunk RED Core) ที่ช่วยแสดงค่าเงินบาท (฿) คู่กับ Eurodollar (eb) โดยอัตโนมัติทั่วทั้งระบบ ทั้งบน Character Sheet, Eurobucks Ledger, และ Item Sheet (รองรับทั้งไอเทมที่เปิดจาก Character Sheet และจาก Compendium)

เวอร์ชันปัจจุบัน: v1.12.0 (cpr-baht-display-v17.zip)

อัตราแลกเปลี่ยนเริ่มต้น: 1 eb = 10 ฿ (ปรับตั้งค่าได้ผ่าน Game Settings)

✨ ฟีเจอร์หลัก

รองรับการแสดงผลครบทุกหน้าต่าง:

Character Sheet: แสดงยอดเงินบาทคู่กับช่อง Eurobucks โดยไม่ล้นกรอบด้านซ้าย

Eurobucks Ledger: แสดงยอดเงินบาทในแนวเดียวกับยอด eb

Item Sheet (Description): แสดงบรรทัด ฿: พร้อมยอดเงินบาทใต้แถว Price: ทั้งไอเทมที่เปิดจาก Compendium และไอเทมที่เปิดจาก Character Sheet (CPRItemSheet)

Item Sheet (Settings): คงช่อง <input> สำหรับกรอกแก้ไขราคา eb ไว้ตามเดิม และแสดงป้ายค่าเงินบาท (≈ ... ฿) อยู่ข้างๆ แบบเรียลไทม์เมื่อพิมพ์เปลี่ยนตัวเลข

อัปเดต DOM อัตโนมัติ: ใช้ TreeWalker ร่วมกับ MutationObserver และ requestAnimationFrame เพื่อให้ตรวจจับและแสดงผลค่าเงินบาทได้ทันแม้หน้าต่างไอเทมย่อยบน Character Sheet จะเรนเดอร์ช้า

ป้องกันการแสดงผลซ้ำซ้อน: ข้ามการสร้างแถว ฿: ซ้ำในแถว Price ที่มีช่อง <input> และไม่มีหน่วย €$ ส่วนเกิน

ปรับแต่งได้ครบผ่าน Game Settings: เปลี่ยนอัตราแลกเปลี่ยน, ตัวปรับราคาตลาด/การต่อรอง (%), รูปแบบข้อความ, การจัดวางบน Character Sheet, เปิด/ปิดในหน้า Item Sheet และปรับธีมสี/รหัสสี #Hex ได้ทันที
