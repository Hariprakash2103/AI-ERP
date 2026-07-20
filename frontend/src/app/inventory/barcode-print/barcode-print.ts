import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ProductService } from '../product';
import jsPDF from 'jspdf';
import JsBarcode from 'jsbarcode';
import { RouterModule } from '@angular/router';
import { NgxBarcode6Module } from 'ngx-barcode6';
import { LucideAngularModule, Download, Package } from 'lucide-angular';

@Component({
  selector: 'app-barcode-print',
  standalone: true,
  imports: [CommonModule, RouterModule, NgxBarcode6Module, LucideAngularModule],
  templateUrl: './barcode-print.html',
})
export class BarcodePrintComponent implements OnInit {

  readonly icons = { Download, Package };

  products:any[] = [];

  constructor(private service:ProductService){}

  ngOnInit(){
    this.service.getProducts().subscribe((res:any)=>{
      this.products = res;
    });
  }


downloadAllBarcodes(){
  const pdf = new jsPDF('p','mm','a4');
  
  // A4 dimensions: 210 x 297 mm
  // Sticker dimensions layout: 3 columns, roughly 60x30mm per sticker
  const stickerWidth = 60;
  const stickerHeight = 35;
  const marginX = 10;
  const marginY = 15;
  const gapX = 5;
  const gapY = 5;
  
  let x = marginX;
  let y = marginY;
  let count = 0;

  this.products.forEach((p)=>{
    if(!p.code) return;

    // Draw small border for sticker boundary preview
    pdf.setDrawColor(200, 200, 200);
    pdf.rect(x, y, stickerWidth, stickerHeight);

    // Center product name
    pdf.setFontSize(9);
    pdf.setTextColor(0, 0, 0);
    let name = p.itemName || '';
    if(name.length > 25) name = name.substring(0, 22) + '...';
    pdf.text(name, x + (stickerWidth/2), y + 5, {align:'center'});

    // Generate Barcode Image
    const canvas = document.createElement('canvas');
    JsBarcode(canvas, p.code.toString(), {
      format: "EAN13",
      width: 2,
      height: 45,
      displayValue: true,
      fontSize: 14,
      margin: 0
    });

    const img = canvas.toDataURL("image/png");

    // Barcode dimensions in PDF
    const bcW = 45;
    const bcH = 20;
    const bcX = x + (stickerWidth - bcW) / 2;
    const bcY = y + 8;

    pdf.addImage(img, 'PNG', bcX, bcY, bcW, bcH);

    // Add Selling Price or M.R.P text at the bottom of the sticker
    pdf.setFontSize(8);
    pdf.text(`MRP: Rs.${(p.rate * (1 + (p.gst||0)/100))|| 0}.00`, x + (stickerWidth/2), y + stickerHeight - 2, {align:'center'});

    count++;

    // Calculate next positions
    x += stickerWidth + gapX;

    // Next row
    if(count % 3 === 0){
      x = marginX;
      y += stickerHeight + gapY; 
    }

    // New page (7 rows per page * 3 columns = 21 stickers per page)
    if(count % 21 === 0){
      pdf.addPage();
      x = marginX;
      y = marginY;
    }
  });

  pdf.save("Professional_Product_Barcodes.pdf");
}

}