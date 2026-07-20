import {
  require_JsBarcode
} from "./chunk-TIC5YREP.js";
import {
  Component,
  Input,
  NgModule,
  Renderer2,
  ViewChild,
  setClassMetadata,
  ɵɵNgOnChangesFeature,
  ɵɵclassMap,
  ɵɵdefineComponent,
  ɵɵdefineInjector,
  ɵɵdefineNgModule,
  ɵɵdirectiveInject,
  ɵɵelement,
  ɵɵloadQuery,
  ɵɵqueryRefresh,
  ɵɵviewQuery
} from "./chunk-UT2CN7QR.js";
import "./chunk-G6ECYYJH.js";
import "./chunk-YVXMBCE5.js";
import "./chunk-RTGP7ALM.js";
import {
  __toESM
} from "./chunk-TXDUYLVM.js";

// node_modules/ngx-barcode6/fesm2022/ngx-barcode6.mjs
var import_jsbarcode = __toESM(require_JsBarcode(), 1);
var _c0 = ["bcElement"];
var _NgxBarcode6Component = class _NgxBarcode6Component {
  get options() {
    return {
      format: this.format,
      lineColor: this.lineColor,
      width: this.width,
      height: this.height,
      displayValue: this.displayValue,
      fontOptions: this.fontOptions,
      font: this.font,
      textAlign: this.textAlign,
      textPosition: this.textPosition,
      textMargin: this.textMargin,
      fontSize: this.fontSize,
      background: this.background,
      margin: this.margin,
      marginTop: this.marginTop,
      marginBottom: this.marginBottom,
      marginLeft: this.marginLeft,
      marginRight: this.marginRight,
      valid: this.valid
    };
  }
  constructor(renderer) {
    this.renderer = renderer;
    this.elementType = "svg";
    this.cssClass = "barcode";
    this.format = "CODE128";
    this.lineColor = "#000000";
    this.width = 2;
    this.height = 100;
    this.displayValue = false;
    this.fontOptions = "";
    this.font = "monospace";
    this.textAlign = "center";
    this.textPosition = "bottom";
    this.textMargin = 2;
    this.fontSize = 20;
    this.background = "#ffffff";
    this.margin = 10;
    this.marginTop = 10;
    this.marginBottom = 10;
    this.marginLeft = 10;
    this.marginRight = 10;
    this.value = "";
    this.valid = () => true;
  }
  ngAfterViewInit() {
    this.createBarcode();
  }
  ngOnChanges() {
    if (this.bcElement) {
      this.createBarcode();
    }
  }
  createBarcode() {
    if (!this.value) {
      return;
    }
    let element;
    switch (this.elementType) {
      case "img":
        element = this.renderer.createElement("img");
        break;
      case "canvas":
        element = this.renderer.createElement("canvas");
        break;
      case "svg":
      default:
        element = this.renderer.createElement("svg", "svg");
    }
    (0, import_jsbarcode.default)(element, this.value, this.options);
    for (const node of this.bcElement.nativeElement.childNodes) {
      this.renderer.removeChild(this.bcElement.nativeElement, node);
    }
    this.renderer.appendChild(this.bcElement.nativeElement, element);
  }
};
_NgxBarcode6Component.ɵfac = function NgxBarcode6Component_Factory(__ngFactoryType__) {
  return new (__ngFactoryType__ || _NgxBarcode6Component)(ɵɵdirectiveInject(Renderer2));
};
_NgxBarcode6Component.ɵcmp = ɵɵdefineComponent({
  type: _NgxBarcode6Component,
  selectors: [["ngx-barcode6"]],
  viewQuery: function NgxBarcode6Component_Query(rf, ctx) {
    if (rf & 1) {
      ɵɵviewQuery(_c0, 5);
    }
    if (rf & 2) {
      let _t;
      ɵɵqueryRefresh(_t = ɵɵloadQuery()) && (ctx.bcElement = _t.first);
    }
  },
  inputs: {
    elementType: [0, "bc-element-type", "elementType"],
    cssClass: [0, "bc-class", "cssClass"],
    format: [0, "bc-format", "format"],
    lineColor: [0, "bc-line-color", "lineColor"],
    width: [0, "bc-width", "width"],
    height: [0, "bc-height", "height"],
    displayValue: [0, "bc-display-value", "displayValue"],
    fontOptions: [0, "bc-font-options", "fontOptions"],
    font: [0, "bc-font", "font"],
    textAlign: [0, "bc-text-align", "textAlign"],
    textPosition: [0, "bc-text-position", "textPosition"],
    textMargin: [0, "bc-text-margin", "textMargin"],
    fontSize: [0, "bc-font-size", "fontSize"],
    background: [0, "bc-background", "background"],
    margin: [0, "bc-margin", "margin"],
    marginTop: [0, "bc-margin-top", "marginTop"],
    marginBottom: [0, "bc-margin-bottom", "marginBottom"],
    marginLeft: [0, "bc-margin-left", "marginLeft"],
    marginRight: [0, "bc-margin-right", "marginRight"],
    value: [0, "bc-value", "value"],
    valid: [0, "bc-valid", "valid"]
  },
  standalone: false,
  features: [ɵɵNgOnChangesFeature],
  decls: 2,
  vars: 2,
  consts: [["bcElement", ""]],
  template: function NgxBarcode6Component_Template(rf, ctx) {
    if (rf & 1) {
      ɵɵelement(0, "div", null, 0);
    }
    if (rf & 2) {
      ɵɵclassMap(ctx.cssClass);
    }
  },
  encapsulation: 2
});
var NgxBarcode6Component = _NgxBarcode6Component;
(() => {
  (typeof ngDevMode === "undefined" || ngDevMode) && setClassMetadata(NgxBarcode6Component, [{
    type: Component,
    args: [{
      standalone: false,
      selector: "ngx-barcode6",
      template: `<div #bcElement [class]="cssClass"></div>`
    }]
  }], () => [{
    type: Renderer2
  }], {
    elementType: [{
      type: Input,
      args: ["bc-element-type"]
    }],
    cssClass: [{
      type: Input,
      args: ["bc-class"]
    }],
    format: [{
      type: Input,
      args: ["bc-format"]
    }],
    lineColor: [{
      type: Input,
      args: ["bc-line-color"]
    }],
    width: [{
      type: Input,
      args: ["bc-width"]
    }],
    height: [{
      type: Input,
      args: ["bc-height"]
    }],
    displayValue: [{
      type: Input,
      args: ["bc-display-value"]
    }],
    fontOptions: [{
      type: Input,
      args: ["bc-font-options"]
    }],
    font: [{
      type: Input,
      args: ["bc-font"]
    }],
    textAlign: [{
      type: Input,
      args: ["bc-text-align"]
    }],
    textPosition: [{
      type: Input,
      args: ["bc-text-position"]
    }],
    textMargin: [{
      type: Input,
      args: ["bc-text-margin"]
    }],
    fontSize: [{
      type: Input,
      args: ["bc-font-size"]
    }],
    background: [{
      type: Input,
      args: ["bc-background"]
    }],
    margin: [{
      type: Input,
      args: ["bc-margin"]
    }],
    marginTop: [{
      type: Input,
      args: ["bc-margin-top"]
    }],
    marginBottom: [{
      type: Input,
      args: ["bc-margin-bottom"]
    }],
    marginLeft: [{
      type: Input,
      args: ["bc-margin-left"]
    }],
    marginRight: [{
      type: Input,
      args: ["bc-margin-right"]
    }],
    value: [{
      type: Input,
      args: ["bc-value"]
    }],
    valid: [{
      type: Input,
      args: ["bc-valid"]
    }],
    bcElement: [{
      type: ViewChild,
      args: ["bcElement"]
    }]
  });
})();
var _NgxBarcode6Module = class _NgxBarcode6Module {
};
_NgxBarcode6Module.ɵfac = function NgxBarcode6Module_Factory(__ngFactoryType__) {
  return new (__ngFactoryType__ || _NgxBarcode6Module)();
};
_NgxBarcode6Module.ɵmod = ɵɵdefineNgModule({
  type: _NgxBarcode6Module,
  declarations: [NgxBarcode6Component],
  exports: [NgxBarcode6Component]
});
_NgxBarcode6Module.ɵinj = ɵɵdefineInjector({});
var NgxBarcode6Module = _NgxBarcode6Module;
(() => {
  (typeof ngDevMode === "undefined" || ngDevMode) && setClassMetadata(NgxBarcode6Module, [{
    type: NgModule,
    args: [{
      declarations: [NgxBarcode6Component],
      imports: [],
      exports: [NgxBarcode6Component]
    }]
  }], null, null);
})();
export {
  NgxBarcode6Component,
  NgxBarcode6Module
};
//# sourceMappingURL=ngx-barcode6.js.map
