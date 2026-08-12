<script setup lang="ts">
import {open} from "@tauri-apps/plugin-dialog";
import {ref} from "vue";

const path = ref<string>("请选择文件")

const handleClickFilePickerButton = () => {
    open({
        title: '这是标题',
        multiple: true,
        directory: false,
        filters: [{
            name: "视频文件",
            extensions: ['mp4']
        }]
    }).then((selectedPath) => {
        if (selectedPath) {
            path.value = selectedPath.join('\n')
        }
    }).catch((e) => {
        console.error(e)
    })

}
</script>

<template>
    <button @click="handleClickFilePickerButton">选择文件</button>
    <br>
    {{ path }}
</template>

<style scoped>

</style>