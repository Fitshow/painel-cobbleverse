//! Quanto um item empilha e quantos espaços do inventário uma quantidade ocupa.
//!
//! O catálogo (#36) só tem os ids; o tamanho da pilha não fica nos arquivos dos mods (é
//! código), então vem de regras pelo nome do id: ferramentas, armaduras e afins não empilham,
//! alguns itens empilham até 16 e o resto até 64 (como as Poké Bolas do Cobblemon).

/// Espaços do inventário principal de um jogador.
pub const ESPACOS_INVENTARIO: u32 = 36;

/// Sufixos e nomes de itens que não empilham.
const NAO_EMPILHAM_SUFIXO: &[&str] = &[
    "_sword",
    "_pickaxe",
    "_axe",
    "_shovel",
    "_hoe",
    "_helmet",
    "_chestplate",
    "_leggings",
    "_boots",
    "_boat",
    "_chest_boat",
    "_raft",
    "_horse_armor",
    "_minecart",
    "_bucket",
    "_shulker_box",
    "_pottery_sherd_unused",
];
const NAO_EMPILHAM: &[&str] = &[
    "shears",
    "bow",
    "crossbow",
    "trident",
    "shield",
    "elytra",
    "fishing_rod",
    "carrot_on_a_stick",
    "warped_fungus_on_a_stick",
    "flint_and_steel",
    "potion",
    "splash_potion",
    "lingering_potion",
    "totem_of_undying",
    "saddle",
    "minecart",
    "enchanted_book",
    "writable_book",
    "written_book",
    "mace",
    "brush",
    "spyglass",
    "shulker_box",
    "cake",
    "milk_bucket",
    "goat_horn",
    "bundle",
    "turtle_helmet",
    "debug_stick",
    "knowledge_book",
    "mushroom_stew",
    "rabbit_stew",
    "beetroot_soup",
    "suspicious_stew",
];
/// Itens que empilham até 16.
const PILHA_16_SUFIXO: &[&str] = &["_sign", "_hanging_sign", "_banner", "_egg"];
const PILHA_16: &[&str] = &[
    "ender_pearl",
    "snowball",
    "egg",
    "bucket",
    "honey_bottle",
    "armor_stand",
    "written_book_copy",
    "blue_egg",
    "brown_egg",
];

/// Tamanho da pilha do item (1, 16 ou 64).
pub fn tamanho_pilha(id: &str) -> u32 {
    let nome = id.rsplit(':').next().unwrap_or(id);
    let nome = nome.rsplit('/').next().unwrap_or(nome);
    if nome.starts_with("music_disc_")
        || NAO_EMPILHAM.contains(&nome)
        || NAO_EMPILHAM_SUFIXO.iter().any(|s| nome.ends_with(s))
    {
        1
    } else if PILHA_16.contains(&nome) || PILHA_16_SUFIXO.iter().any(|s| nome.ends_with(s)) {
        16
    } else {
        64
    }
}

/// Quantos espaços do inventário `quantidade` desse item ocupa.
pub fn espacos(quantidade: u32, pilha: u32) -> u32 {
    quantidade.div_ceil(pilha.max(1))
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn pilha_pelo_nome_do_item() {
        for (id, pilha) in [
            ("minecraft:shears", 1),
            ("minecraft:diamond_sword", 1),
            ("minecraft:netherite_chestplate", 1),
            ("minecraft:water_bucket", 1),
            ("minecraft:music_disc_cat", 1),
            ("minecraft:red_shulker_box", 1),
            ("minecraft:ender_pearl", 16),
            ("minecraft:oak_sign", 16),
            ("minecraft:white_banner", 16),
            ("minecraft:bucket", 16),
            ("minecraft:diamond", 64),
            ("minecraft:stone", 64),
            ("cobblemon:poke_ball", 64),
            ("cobblemon:rare_candy", 64),
            ("mod:pasta/subpasta/shears", 1),
        ] {
            assert_eq!(tamanho_pilha(id), pilha, "{id}");
        }
    }

    #[test]
    fn calcula_os_espacos() {
        assert_eq!(espacos(36, 1), 36);
        assert_eq!(espacos(36, 64), 1);
        assert_eq!(espacos(64, 64), 1);
        assert_eq!(espacos(65, 64), 2);
        assert_eq!(espacos(17, 16), 2);
        assert_eq!(espacos(2304, 64), ESPACOS_INVENTARIO);
        assert_eq!(espacos(1, 0), 1, "pilha 0 não divide por zero");
    }
}
