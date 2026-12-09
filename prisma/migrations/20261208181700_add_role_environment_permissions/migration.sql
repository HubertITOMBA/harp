-- Association directe des environnements aux rôles.
-- Préparé hors connexion. Non appliqué.
-- Seule évolution physique : création de la table harproleenv, vide.

CREATE TABLE `harproleenv` (
    `roleId` INTEGER NOT NULL,
    `envId` INTEGER NOT NULL,
    `datmaj` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    INDEX `harproleenv_envId_idx`(`envId`),
    PRIMARY KEY (`roleId`, `envId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `harproleenv`
  ADD CONSTRAINT `harproleenv_roleId_fkey`
  FOREIGN KEY (`roleId`) REFERENCES `harproles`(`id`)
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `harproleenv`
  ADD CONSTRAINT `harproleenv_envId_fkey`
  FOREIGN KEY (`envId`) REFERENCES `envsharp`(`id`)
  ON DELETE CASCADE ON UPDATE CASCADE;
