#!/usr/bin/env zsh

DOTFILES=${0:A:h}

for d in $( ls $DOTFILES )
do
  # ignore this script.
  [[ $0:t == $d ]] && continue
  if [[ ! -e ~/.$d ]]
  then ln -sfv $DOTFILES/$d ~/.$d
  elif [[ $( readlink -f ~/.$d ) != $( readlink -f $DOTFILES/$d ) ]]
  then print "Conflicting dotfile: ~/.$d" >&2
  fi
done

dot_keybindings=$DOTFILES/config/KeyBindings/DefaultKeyBinding.dict
lib_keybindings=~/Library/Keybindings/DefaultKeyBinding.dict
if [[
  -f $lib_keybindings &&
  -z $( find ${dot_keybindings:h} -xdev -samefile $lib_keybindings )
]]
then
  print "Hard linking ~/Library/DefaultKeyBinding.dict to dotfile."
  ln -f $lib_keybindings $dot_keybindings
elif [[ ! -f $lib_keybindings ]]
then
  print "Hard linking dotfile to ~/Library/KeyBindings/DefaultKeyBinding.dict."
  mkdir -p ${lib_keybindings:h}
  ln $dot_keybindings $lib_keybindings
fi

case $( sysctl -n sysctl.proc_translated ) in
  0) __brew_path=/opt/homebrew/bin/brew ;;
  1) __brew_path=/usr/local/bin/brew ;;
esac

if [[ ! -f $__brew_path ]]
then
  print "Installing homebrew.sh…"
  if /bin/bash -c "$(
    curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh
  )"
  then
    source $DOTFILES/config/.zshrc
    print "Ignore brew setup instructions. Shell integration has been preconfigured."
    print "Installing brew basic-setup…"
    brew bundle --file $DOTFILES/config}/brew/basic-setup
  fi
else
  print "homebrew is already installed."
  exit
fi

