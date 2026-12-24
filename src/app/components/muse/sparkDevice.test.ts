import {test} from "node:test";import assert from "node:assert/strict";
import {classifySparkDevice} from "./sparkDevice.ts";
test("iPhone Pro Max Dynamic Island",()=>{const d=classifySparkDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",5,428,926,59);assert.deepEqual([d.os,d.form,d.notch],["ios","phone",true]);});
test("Android phone no notch inset",()=>{const d=classifySparkDevice("Mozilla/5.0 (Linux; Android 15; Pixel 9)",5,412,915,0);assert.deepEqual([d.os,d.form,d.notch],["android","phone",false]);});
test("desktop",()=>{const d=classifySparkDevice("Mozilla/5.0 (Windows NT 10.0)",0,1440,900,0);assert.deepEqual([d.os,d.form,d.notch],["desktop","desktop",false]);});
test("iPad desktop UA touch",()=>{const d=classifySparkDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X)",5,820,1180,24);assert.equal(d.os,"ios");assert.equal(d.form,"tablet");});
