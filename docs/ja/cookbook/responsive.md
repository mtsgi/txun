---
title: "レスポンシブ UI"
description: "コンテナクエリで 2 カラムアプリを狭いウィンドウに対応させます。"
order: 260
---

# レスポンシブ UI

<a name="layout"></a>

## ウィンドウ本文の幅を使う

メイン列を可変幅、操作列を固定幅にし、ウィンドウが狭くなったら操作列をエディタの下へ動かします。`minmax(0, 1fr)` を使い、長文がどちらのレイアウトでも折り返せるようにします。

```css
.example-notes {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 10rem;
  gap: 1rem;
}
@container (max-width: 520px) {
  .example-notes {
    grid-template-columns: minmax(0, 1fr);
  }
}
```

<a name="verify"></a>

## ウィンドウ表示を確認

デスクトップでウィンドウをリサイズし、タッチ端末の幅でもアプリを開きます。両レイアウトでキーボード操作、両テーマ、日英で長いテキストのはみ出しを確認します。
