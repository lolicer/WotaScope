<script setup lang="ts">
import {ref} from "vue";
import {open} from "@tauri-apps/plugin-dialog";

const path = ref<string | null>(null);

const selectPath = async () => {
    try {
        const file = await open({
            multiple: false,
            directory: false
        })

        if (file) {
            path.value = file
        }
    } catch (e) {

    }
}
</script>

<template>
    <button @click="selectPath">选择文件夹</button>
    {{ path }}
</template>

<style scoped>
</style>