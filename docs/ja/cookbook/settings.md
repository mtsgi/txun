---
title: "設定を永続化する"
description: "デスクトップストレージにアプリの設定を読み書きします。"
order: 240
---

# 設定を永続化する

<a name="example"></a>

## 折り返し設定を保存

アプリ固有のキーを使い、セットアップで既定値を指定します。保存できなかった場合は呼び出し側でエラーを案内します。

```ts docs/examples/ExampleNotesApp.vue sample=state
const { loadState, saveState } = useDesktopStorage()
const storageKey = 'app:example-notes:settings'
const settings = ref({ wrap: true })

onMounted(async () => {
  settings.value = await loadState<typeof settings.value>(storageKey) ?? settings.value
})

async function setWrap(wrap: boolean): Promise<void> {
  const next = { ...settings.value, wrap }
  await saveState(storageKey, next)
  settings.value = next
}
```

<a name="migration"></a>

## 設定項目の追加

項目を追加する際には保存値と既定値を統合し、古い値や信頼できない値を検証します。UI の連続操作で保存する場合は書き込みを直列化するか、操作をデバウンスします。
